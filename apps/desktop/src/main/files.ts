import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { comprehendLimits, resolveLimits, screenLimits, watchLimits, type FileReading } from "@venom/contracts";
import type { FindResult, FoundFile, ReadResult } from "../shared/bridge.ts";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { extractImages, extractText, getDocumentProxy, inspectPages } from "unpdf";

export type FileRead =
  | { readonly kind: "read"; readonly reading: FileReading; readonly summary: string }
  | { readonly kind: "unread"; readonly detail: string };

interface Found {
  readonly path: string;
  readonly modified: number;
}

const searchDepth = 4;
const searchLimit = 20_000;
const largestBytes = 40 * 1024 * 1024;
const skipped = new Set(["node_modules", "appdata", "$recycle.bin", "venv", ".venv"]);
const plainText = new Set([".txt", ".csv", ".tsv", ".md", ".json", ".log", ".xml", ".html", ".htm", ".yaml", ".yml", ".ini", ".sql"]);
const sheets = new Set([".xlsx", ".xlsm"]);
const scanText = 20;
const scanCover = 0.5;
const scanPixelsMost = 36_000_000;

export function homePlaces(home: string = homedir()): string[] {
  return ["Downloads", "Documents", "Desktop"].map((place) => join(home, place));
}

export function knownPlaces(known: readonly string[], home: string = homedir()): string[] {
  return [...new Set([...known.filter((place) => place.trim() !== ""), ...homePlaces(home)])];
}

const imageKinds = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".heic", ".tif", ".tiff", ".avif"]);
const videoKinds = new Set([".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v", ".wmv", ".flv"]);
const videoTypes: Record<string, string> = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".wmv": "video/x-ms-wmv", ".flv": "video/x-flv" };
const documentKinds = new Set([".pdf", ".docx", ".doc", ".txt", ".md", ".csv", ".tsv", ".xlsx", ".xlsm", ".pptx", ".json", ".rtf", ".odt"]);

export function fileKind(name: string): FoundFile["kind"] {
  const kind = extname(name).toLowerCase();
  if (imageKinds.has(kind)) {
    return "image";
  }
  if (videoKinds.has(kind)) {
    return "video";
  }
  if (documentKinds.has(kind)) {
    return "doc";
  }
  return "other";
}

const foundLimit = 60;

async function literalFolder(asked: string, places: readonly string[], home: string): Promise<string | null> {
  const native = asked.replace(/[\\/]+/g, sep);
  const direct = isAbsolute(native) ? native : join(home, native);
  if (!places.some((place) => direct === place || inside(direct, place))) {
    return null;
  }
  const found = await stat(direct).catch(() => null);
  return found?.isDirectory() === true ? direct : null;
}

interface Entry {
  readonly path: string;
  readonly modified: number;
  readonly dir: boolean;
}

async function walkEntries(places: readonly string[]): Promise<Entry[]> {
  const out: Entry[] = [];
  const queue = places.map((place) => ({ folder: place, depth: 0 }));
  for (let next = queue.shift(); next !== undefined && out.length < searchLimit; next = queue.shift()) {
    const entries = await readdir(next.folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      if (lower.startsWith(".") || lower.startsWith("~$") || skipped.has(lower)) {
        continue;
      }
      const path = join(next.folder, entry.name);
      const found = await stat(path).catch(() => null);
      if (found?.isDirectory() === true) {
        out.push({ path, modified: found.mtimeMs, dir: true });
        if (next.depth < searchDepth) {
          queue.push({ folder: path, depth: next.depth + 1 });
        }
      } else if (found?.isFile() === true) {
        out.push({ path, modified: found.mtimeMs, dir: false });
      }
    }
  }
  return out;
}

function editDistance(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  const cols = b.length;
  if (a.length === 0) {
    return cols;
  }
  if (cols === 0) {
    return a.length;
  }
  let prev: number[] = [];
  for (let column = 0; column <= cols; column += 1) {
    prev.push(column);
  }
  for (let row = 1; row <= a.length; row += 1) {
    const curr: number[] = [row];
    for (let column = 1; column <= cols; column += 1) {
      const cost = a.charCodeAt(row - 1) === b.charCodeAt(column - 1) ? 0 : 1;
      curr.push(Math.min((prev[column] ?? 0) + 1, (curr[column - 1] ?? 0) + 1, (prev[column - 1] ?? 0) + cost));
    }
    prev = curr;
  }
  return prev[cols] ?? 0;
}

function sameName(name: string, asked: string): boolean {
  if (name === asked) {
    return true;
  }
  const shortest = Math.min(name.length, asked.length);
  return shortest >= 4 && editDistance(name, asked) <= Math.max(1, Math.floor(shortest / 4));
}

async function findTarget(asked: string, places: readonly string[]): Promise<string | null> {
  const wanted = asked.toLowerCase();
  const named = (await walkEntries(places))
    .filter((entry) => entry.dir && sameName(basename(entry.path).toLowerCase(), wanted))
    .toSorted((first, second) => second.modified - first.modified);
  return named[0]?.path ?? null;
}

export async function foundInFolder(folder: string, places: readonly string[], home: string = homedir()): Promise<FindResult> {
  const asked = folder.trim();
  if (asked === "") {
    return { ok: false, reason: "Tell VENOM which folder to look in." };
  }
  const resolved = (await literalFolder(asked, places, home)) ?? (await findTarget(asked, places));
  if (resolved === null) {
    return { ok: false, reason: `VENOM looked in your Downloads, Documents and Desktop but could not find "${asked}".` };
  }
  return readFolderAt(resolved, asked);
}

export async function readFolderAt(resolved: string, asked: string): Promise<FindResult> {
  const entries = await readdir(resolved, { withFileTypes: true }).catch(() => null);
  if (entries === null) {
    return { ok: false, reason: `VENOM could not open "${asked}". Check the folder name.` };
  }
  const files: FoundFile[] = [];
  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (!entry.isFile() || lower.startsWith(".") || lower.startsWith("~$") || partialName(lower)) {
      continue;
    }
    const path = join(resolved, entry.name);
    const found = await stat(path).catch(() => null);
    if (found?.isFile() === true) {
      files.push({ name: entry.name, path, kind: fileKind(entry.name), bytes: found.size });
    }
  }
  files.sort((left, right) => left.name.localeCompare(right.name));
  return { ok: true, folder: resolved, files: files.slice(0, foundLimit) };
}

export interface FolderChoice {
  readonly name: string;
  readonly path: string;
}

export async function folderChoices(places: readonly string[], limit: number = resolveLimits.folders): Promise<FolderChoice[]> {
  const entries = await walkEntries(places);
  return entries
    .filter((entry) => entry.dir)
    .slice(0, limit)
    .map((entry) => ({ name: folderLabel(entry.path, places), path: entry.path }));
}

function folderLabel(path: string, places: readonly string[]): string {
  const place = places.find((root) => inside(path, root));
  const label = place === undefined ? basename(path) : [basename(place), ...relative(place, path).split(sep)].join("\\");
  return label.slice(-resolveLimits.name);
}

function partialName(name: string): boolean {
  return [".crdownload", ".part", ".partial", ".tmp"].some((ending) => name.endsWith(ending));
}

function snippetOf(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return clip(lines.slice(0, 3).join(" · "), 180);
}

export async function understand(path: string, places: readonly string[]): Promise<ReadResult> {
  const asked = path.trim();
  if (!isAbsolute(asked) || !places.some((place) => inside(asked, place))) {
    return { ok: false, reason: "VENOM reads files only inside your Downloads, Documents and Desktop." };
  }
  const found = await stat(asked).catch(() => null);
  if (found?.isFile() !== true) {
    return { ok: false, reason: "VENOM could not open that file." };
  }
  const name = basename(asked);
  const kind = fileKind(name);
  if (kind === "image") {
    return { ok: true, sense: { name, kind, parts: "an image", snippet: "VENOM will look at this picture while it works the job." } };
  }
  if (kind === "video") {
    return { ok: true, sense: { name, kind, parts: "a video", snippet: "VENOM will watch this while it works the job." } };
  }
  if (found.size > largestBytes) {
    return { ok: false, reason: clip(`"${name}" is too big to read straight from the disk.`) };
  }
  try {
    const { text, parts } = await contents(asked);
    return { ok: true, sense: { name, kind, parts, snippet: snippetOf(text) } };
  } catch (error) {
    const reason = error instanceof UnreadableKind ? error.message : `VENOM could not read "${name}"`;
    return { ok: false, reason: clip(`${reason}.`) };
  }
}

export interface JobSource {
  readonly path: string;
  readonly name: string;
  readonly kind: FoundFile["kind"];
  readonly parts: string;
  readonly text: string;
  readonly scans: readonly number[];
}

export interface WholeVideo {
  readonly key: string;
  readonly data: string;
}

export interface PagePixels {
  readonly page: number;
  readonly width: number;
  readonly height: number;
  readonly bgra: Buffer;
}

export async function jobSource(path: string, places: readonly string[]): Promise<JobSource | null> {
  const asked = path.trim();
  if (!isAbsolute(asked) || !places.some((place) => inside(asked, place))) {
    return null;
  }
  const found = await stat(asked).catch(() => null);
  if (found?.isFile() !== true) {
    return null;
  }
  const name = basename(asked).slice(-comprehendLimits.name);
  const kind = fileKind(name);
  const bare = (parts: string): JobSource => ({ path: asked, name, kind, parts, text: "", scans: [] });
  if (kind === "image") {
    return bare("an image");
  }
  if (kind === "video") {
    return bare("a video");
  }
  if (found.size > largestBytes) {
    return bare("too big to read");
  }
  try {
    const { text, parts, scans } = await contents(asked);
    return { path: asked, name, kind, parts: clip(parts, comprehendLimits.parts), text, scans };
  } catch {
    return bare("could not be read");
  }
}

export async function readNamed(asked: string, places: readonly string[]): Promise<FileRead> {
  const found = await located(asked.trim(), places);
  if (found === null) {
    return { kind: "unread", detail: clip(`I could not find a file named "${asked.trim()}" in Downloads, Documents or Desktop.`) };
  }
  const name = basename(found.path);
  const size = (await stat(found.path)).size;
  if (size > largestBytes) {
    return { kind: "unread", detail: clip(`"${name}" is too big to read straight from the disk, so open it on the screen instead.`) };
  }
  try {
    const { text, parts } = await contents(found.path);
    const cut = text.length > screenLimits.readText;
    return {
      kind: "read",
      reading: { file: clip(found.path, screenLimits.fileName), text: cut ? text.slice(0, screenLimits.readText) : text, cut },
      summary: clip(`Read "${name}" straight from the disk: ${parts}${cut ? ", cut short because it is long" : ""}.`),
    };
  } catch (error) {
    const reason = error instanceof UnreadableKind ? error.message : `I could not read "${name}"`;
    return { kind: "unread", detail: clip(`${reason}, so open it on the screen instead.`) };
  }
}

class UnreadableKind extends Error {}

export async function wholeVideo(path: string, most: number = watchLimits.file): Promise<WholeVideo | null> {
  const type = videoTypes[extname(path).toLowerCase()];
  const { size } = await stat(path);
  if (type === undefined || size === 0 || size > most) {
    return null;
  }
  const bytes = await readFile(path);
  return { key: `file:${createHash("sha256").update(bytes).digest("hex")}`, data: `data:${type};base64,${bytes.toString("base64")}` };
}

export async function scanPixels(path: string, pages: readonly number[]): Promise<PagePixels[]> {
  const document = await getDocumentProxy(new Uint8Array(await readFile(path)));
  try {
    const found: PagePixels[] = [];
    for (const page of pages) {
      const images = await extractImages(document, page).catch(() => []);
      const largest = images.filter((image) => image.width * image.height <= scanPixelsMost).sort((left, right) => right.width * right.height - left.width * left.height)[0];
      if (largest !== undefined) {
        found.push({ page, width: largest.width, height: largest.height, bgra: onWhite(largest.data) });
      }
    }
    return found;
  } finally {
    await document.cleanup();
  }
}

export function onWhite(rgba: Uint8Array): Buffer {
  const bgra = Buffer.allocUnsafe(rgba.length);
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    const alpha = rgba[at + 3] ?? 255;
    const paper = 255 * (255 - alpha) + 127;
    bgra[at] = ((rgba[at + 2] ?? 0) * alpha + paper) / 255;
    bgra[at + 1] = ((rgba[at + 1] ?? 0) * alpha + paper) / 255;
    bgra[at + 2] = ((rgba[at] ?? 0) * alpha + paper) / 255;
    bgra[at + 3] = 255;
  }
  return bgra;
}

export function scannedPages(texts: readonly string[], covers: readonly number[]): number[] {
  return texts.flatMap((text, index) => (text.replace(/\s+/g, "").length < scanText && (covers[index] ?? 0) >= scanCover ? [index + 1] : []));
}

export function withScanMarks(texts: readonly string[], scans: readonly number[]): string {
  return texts
    .map((text, index) => (scans.includes(index + 1) ? `[Page ${index + 1} has no text, it is a scan]` : text.trim()))
    .filter((text) => text !== "")
    .join("\n");
}

async function located(asked: string, places: readonly string[]): Promise<Found | null> {
  if (isAbsolute(asked) && places.some((place) => inside(asked, place))) {
    const known = await fileAt(asked);
    if (known !== null) {
      return known;
    }
  }
  const wanted = words(basename(asked));
  if (wanted.length === 0) {
    return null;
  }
  const exact = (name: string) => words(name).join(" ") === wanted.join(" ") || words(stem(name)).join(" ") === wanted.join(" ");
  const partly = (name: string) => {
    const have = words(name).join(" ");
    return wanted.every((word) => have.includes(word));
  };
  const all = await listed(places);
  const best = all.filter(({ path }) => exact(basename(path)));
  const near = best.length > 0 ? best : all.filter(({ path }) => partly(basename(path)));
  return near.toSorted((first, second) => second.modified - first.modified)[0] ?? null;
}

function inside(path: string, place: string): boolean {
  const way = relative(place, path);
  return way !== "" && !way.startsWith("..") && !isAbsolute(way);
}

async function listed(places: readonly string[]): Promise<Found[]> {
  const files: Found[] = [];
  const queue = places.map((place) => ({ folder: place, depth: 0 }));
  for (let next = queue.shift(); next !== undefined && files.length < searchLimit; next = queue.shift()) {
    const entries = await readdir(next.folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      if (lower.startsWith(".") || lower.startsWith("~$") || skipped.has(lower)) {
        continue;
      }
      const path = join(next.folder, entry.name);
      if (entry.isDirectory() && next.depth < searchDepth) {
        queue.push({ folder: path, depth: next.depth + 1 });
      } else if (entry.isFile()) {
        const known = await fileAt(path);
        if (known !== null) {
          files.push(known);
        }
      }
    }
  }
  return files;
}

async function fileAt(path: string): Promise<Found | null> {
  const found = await stat(path).catch(() => null);
  return found?.isFile() === true ? { path, modified: found.mtimeMs } : null;
}

interface Contents {
  readonly text: string;
  readonly parts: string;
  readonly scans: readonly number[];
}

async function contents(path: string): Promise<Contents> {
  const kind = extname(path).toLowerCase();
  if (sheets.has(kind)) {
    return { ...(await workbook(path)), scans: [] };
  }
  const bytes = await readFile(path);
  if (plainText.has(kind)) {
    const text = bytes.toString("utf8").replace(/^﻿/, "");
    return { text, parts: counted(text.split(/\r?\n/).length, "line"), scans: [] };
  }
  if (kind === ".docx") {
    const { value } = await mammoth.extractRawText({ buffer: bytes });
    return { text: value.trim(), parts: counted(value.length, "character"), scans: [] };
  }
  if (kind === ".pdf") {
    const document = await getDocumentProxy(new Uint8Array(bytes));
    const { text, totalPages } = await extractText(document, { mergePages: false });
    const { pages } = await inspectPages(document);
    const scans = scannedPages(text, pages.map((page) => page.imageCoverage));
    return { text: withScanMarks(text, scans), parts: scans.length === 0 ? counted(totalPages, "page") : `${counted(totalPages, "page")}, ${scans.length} scanned`, scans };
  }
  throw new UnreadableKind(`I cannot read ${kind === "" ? "this kind of" : kind} files straight from the disk yet`);
}

async function workbook(path: string): Promise<{ readonly text: string; readonly parts: string }> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(createReadStream(path));
  const lines: string[] = [];
  let rows = 0;
  for (const sheet of book.worksheets) {
    const sheetRows: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell) => {
        cells.push(cell.text.replace(/\s+/g, " ").trim());
      });
      sheetRows.push(`${row.number}: ${cells.join(" | ")}`);
    });
    rows += sheetRows.length;
    lines.push(`Sheet "${sheet.name}", ${counted(sheetRows.length, "row")}:`, ...sheetRows, "");
  }
  return { text: lines.join("\n").trim(), parts: `${counted(book.worksheets.length, "sheet")}, ${counted(rows, "row")}` };
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
}

function stem(name: string): string {
  return name.slice(0, name.length - extname(name).length);
}

function counted(count: number, thing: string): string {
  return `${count.toLocaleString("en-US")} ${thing}${count === 1 ? "" : "s"}`;
}

function clip(text: string, limit: number = screenLimits.detail): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 3)}...`;
}
