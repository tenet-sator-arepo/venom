import { comprehendLimits, searchLimits, type ComprehendFile, type WebFound } from "@venom/contracts";
import type { Explored, ExploredSource, FindResult } from "../shared/bridge.ts";
import type { FileRead, JobSource } from "./files.ts";
import type { Kept, ReadingTools } from "./job-reading.ts";
import { allot, linkSource, readSource, youtubeLinks } from "./job-reading.ts";
import { pageAddress } from "./page-text.ts";

export type EntryKind = "video" | "page" | "path" | "words";

export interface Entry {
  readonly kind: EntryKind;
  readonly value: string;
}

export interface ExploredFile {
  readonly file: ComprehendFile;
  readonly parts: readonly string[];
}

export interface ExploreTools extends ReadingTools {
  readonly readPage: (address: string) => Promise<FileRead>;
  readonly isFile: (path: string) => Promise<boolean>;
  readonly fileSource: (path: string) => Promise<JobSource | null>;
  readonly folder: (asked: string) => Promise<FindResult>;
  readonly search: (query: string) => Promise<readonly WebFound[] | null>;
  readonly kept: Kept<ExploredFile>;
}

const absolute = /^(?:[a-z]:[\\/]|\\\\|\/)/i;

export function exploreEntry(text: string): Entry | null {
  const value = text.trim();
  if (value === "") {
    return null;
  }
  const video = youtubeLinks(value)[0];
  if (video !== undefined) {
    return { kind: "video", value: video };
  }
  const link = /https?:\/\/[^\s"'<>]+/iu.exec(value)?.[0];
  if (link !== undefined) {
    const page = pageAddress(link.replace(/[.,;:!?)]+$/u, ""));
    return page === null ? null : { kind: "page", value: page };
  }
  const bare = value.replace(/^"(.*)"$/u, "$1");
  if (absolute.test(bare)) {
    return { kind: "path", value: bare };
  }
  return { kind: "words", value: value.slice(0, searchLimits.query) };
}

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

function lastPart(path: string): string {
  return path.split(/[\\/]/u).filter((part) => part !== "").pop() ?? path;
}

function source(partial: Pick<ExploredSource, "key" | "kind" | "name" | "title" | "detail" | "ref"> & Partial<ExploredSource>): ExploredSource {
  return { paths: [], moments: [], heard: null, length: null, found: [], ...partial };
}

async function watchLink(link: string, tools: ExploreTools): Promise<Explored> {
  const read = await readSource(linkSource(link), 0, tools);
  const watched = tools.watched.recall(`link:${link}`);
  if (watched === undefined) {
    return { ok: false, reason: "VENOM could not watch this video. Check that it is public and try again." };
  }
  const key = `link:${link}`;
  tools.kept.keep(key, read);
  const said = watched.moments.find((moment) => moment.said !== "")?.said ?? null;
  return {
    ok: true,
    source: source({
      key,
      kind: "video",
      name: read.file.name,
      title: clip(watched.about.split(/(?<=\.)\s/u)[0] ?? link, 120),
      detail: `${watched.length === "" ? "length unknown" : watched.length} · watched, ${watched.moments.length} ${watched.moments.length === 1 ? "moment" : "moments"}${watched.heard ? ", sound heard" : ""}`,
      ref: link,
      moments: watched.moments,
      heard: watched.heard ? said : null,
      length: watched.length === "" ? null : watched.length,
    }),
  };
}

async function readWebPage(address: string, tools: ExploreTools): Promise<Explored> {
  const page = await tools.readPage(address);
  if (page.kind === "unread") {
    return { ok: false, reason: page.detail };
  }
  const title = clip(page.reading.text.split("\n")[0]?.trim() || address, comprehendLimits.name);
  const key = `page:${address}`;
  const read = await readSource({ path: address, name: title, kind: "doc", parts: "a web page", text: page.reading.text, scans: [] }, 0, tools);
  tools.kept.keep(key, read);
  const host = URL.canParse(address) ? new URL(address).host.replace(/^www\./u, "") : address;
  return { ok: true, source: source({ key, kind: "page", name: read.file.name, title: clip(title, 120), detail: `${host} · ${read.file.parts}`, ref: address }) };
}

function folderFound(found: FindResult & { readonly ok: true }): Explored {
  const reads = Math.min(found.files.length, comprehendLimits.files);
  const detail = found.files.length === 0 ? "no files in it" : `${found.files.length} ${found.files.length === 1 ? "file" : "files"}${found.files.length > reads ? `, VENOM reads the first ${reads}` : ""}`;
  return { ok: true, source: source({ key: `folder:${found.folder}`, kind: "folder", name: lastPart(found.folder), title: lastPart(found.folder), detail, ref: found.folder, paths: found.files.slice(0, reads).map((file) => file.path) }) };
}

export async function explore(text: string, web: boolean, tools: ExploreTools): Promise<Explored> {
  const entry = exploreEntry(text);
  if (entry === null) {
    return { ok: false, reason: "Paste a link or a path, or say what to look for." };
  }
  if (entry.kind === "video") {
    return watchLink(entry.value, tools);
  }
  if (entry.kind === "page") {
    return readWebPage(entry.value, tools);
  }
  if (entry.kind === "path" && (await tools.isFile(entry.value))) {
    const file = await tools.fileSource(entry.value);
    return file === null
      ? { ok: false, reason: "VENOM only reads files in your Downloads, Documents and Desktop." }
      : { ok: true, source: source({ key: `file:${entry.value}`, kind: "file", name: file.name, title: file.name, detail: file.parts, ref: entry.value, paths: [entry.value] }) };
  }
  const found = await tools.folder(entry.value);
  if (found.ok) {
    return folderFound(found);
  }
  if (entry.kind === "path" || !web) {
    return { ok: false, reason: entry.kind === "path" ? found.reason : `${found.reason} Turn on web search to look it up online.` };
  }
  const results = await tools.search(entry.value);
  if (results === null) {
    return { ok: false, reason: "VENOM could not search the web right now. Try again in a moment." };
  }
  if (results.length === 0) {
    return { ok: false, reason: `VENOM searched the web for "${entry.value}" but found nothing that fits the job.` };
  }
  return { ok: true, source: source({ key: `search:${entry.value}`, kind: "search", name: entry.value, title: `Searched the web: ${clip(entry.value, 90)}`, detail: `${results.length} ${results.length === 1 ? "page" : "pages"} found`, ref: entry.value, found: results }) };
}

export function shareRoom(files: number, explored: number): { readonly files: number; readonly explored: number } {
  const [forFiles = 0, forExplored = 0] = allot([files, explored], comprehendLimits.files);
  return { files: forFiles, explored: forExplored };
}

export function exploredFiles(keys: readonly string[], kept: Kept<ExploredFile>, room: number): { readonly files: ComprehendFile[]; readonly parts: ReadonlyMap<string, readonly string[]> } {
  const files: ComprehendFile[] = [];
  const parts = new Map<string, readonly string[]>();
  for (const key of new Set(keys)) {
    const found = kept.recall(key);
    if (found === undefined || files.length >= room) {
      continue;
    }
    files.push(found.file);
    if (found.parts.length > 0) {
      parts.set(found.file.name, found.parts);
    }
  }
  return { files, parts };
}
