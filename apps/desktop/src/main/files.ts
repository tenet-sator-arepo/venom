import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, join, relative, sep } from "node:path";
import { screenLimits, type FileReading } from "@venom/contracts";
import type { FindResult, FoundFile } from "../shared/bridge.ts";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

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

export function homePlaces(home: string = homedir()): string[] {
  return ["Downloads", "Documents", "Desktop"].map((place) => join(home, place));
}

const imageKinds = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".heic", ".tif", ".tiff", ".avif"]);
const videoKinds = new Set([".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v", ".wmv", ".flv"]);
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

function resolveFolder(asked: string, places: readonly string[], home: string): string | null {
  const native = asked.replace(/[\\/]+/g, sep);
  const direct = isAbsolute(native) ? native : join(home, native);
  return places.some((place) => direct === place || inside(direct, place)) ? direct : null;
}

export async function foundInFolder(folder: string, places: readonly string[], home: string = homedir()): Promise<FindResult> {
  const asked = folder.trim();
  if (asked === "") {
    return { ok: false, reason: "Tell VENOM which folder to look in." };
  }
  const resolved = resolveFolder(asked, places, home);
  if (resolved === null) {
    return { ok: false, reason: `VENOM only looks in your Downloads, Documents and Desktop. "${asked}" is outside those.` };
  }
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

function partialName(name: string): boolean {
  return [".crdownload", ".part", ".partial", ".tmp"].some((ending) => name.endsWith(ending));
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

async function contents(path: string): Promise<{ readonly text: string; readonly parts: string }> {
  const kind = extname(path).toLowerCase();
  if (sheets.has(kind)) {
    return workbook(path);
  }
  const bytes = await readFile(path);
  if (plainText.has(kind)) {
    const text = bytes.toString("utf8").replace(/^﻿/, "");
    return { text, parts: counted(text.split(/\r?\n/).length, "line") };
  }
  if (kind === ".docx") {
    const { value } = await mammoth.extractRawText({ buffer: bytes });
    return { text: value.trim(), parts: counted(value.length, "character") };
  }
  if (kind === ".pdf") {
    const document = await getDocumentProxy(new Uint8Array(bytes));
    const { text, totalPages } = await extractText(document, { mergePages: true });
    return { text: text.trim(), parts: counted(totalPages, "page") };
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
