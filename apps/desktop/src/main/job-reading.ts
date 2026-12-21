import { createHash } from "node:crypto";
import { comprehendLimits, digestLimits, type ComprehendFile, type ComprehendRequest, type Digest, type OpenedPart } from "@venom/contracts";
import type { JobSource } from "./files.ts";
import type { Comprehended } from "./gateway-client.ts";

export interface PartAsk {
  readonly name: string;
  readonly part: number;
  readonly of: number;
  readonly text: string;
}

export interface DigestMemory {
  recall(key: string): Digest | undefined;
  keep(key: string, digest: Digest): void;
}

export interface SeenPage {
  readonly page: number;
  readonly picture: string;
}

export interface Moment {
  readonly at: number;
  readonly picture: string;
}

export interface SeenVideo {
  readonly seconds: number;
  readonly moments: readonly Moment[];
}

export interface ReadingTools {
  readonly shrink: (path: string) => Promise<string | null>;
  readonly scans: (path: string, pages: readonly number[]) => Promise<readonly SeenPage[]>;
  readonly frames: (path: string, count: number) => Promise<SeenVideo | null>;
  readonly readPart: (ask: PartAsk) => Promise<Digest | null>;
  readonly memory: DigestMemory;
}

export interface ReadJob {
  readonly files: ComprehendFile[];
  readonly parts: ReadonlyMap<string, readonly string[]>;
}

export type JobQuestion = Omit<ComprehendRequest, "request_id" | "opened">;

const together = 3;

function clip(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

export function allot(wants: readonly number[], room: number = comprehendLimits.pictures): number[] {
  const given = wants.map(() => 0);
  let left = room;
  let moved = true;
  while (left > 0 && moved) {
    moved = false;
    for (const [index, want] of wants.entries()) {
      if (left > 0 && (given[index] ?? 0) < want) {
        given[index] = (given[index] ?? 0) + 1;
        left -= 1;
        moved = true;
      }
    }
  }
  return given;
}

export function frameTimes(seconds: number, count: number): number[] {
  if (!Number.isFinite(seconds) || seconds <= 0 || count < 1) {
    return count < 1 ? [] : [0];
  }
  return Array.from({ length: count }, (_, index) => Math.round(((index + 0.5) * seconds * 10) / count) / 10);
}

export function momentWords(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

function wanted(source: JobSource): number {
  if (source.kind === "image") {
    return 1;
  }
  return source.kind === "video" ? comprehendLimits.pictures : source.scans.length;
}

async function watchVideo(source: JobSource, room: number, tools: ReadingTools): Promise<ComprehendFile> {
  const { name, kind } = source;
  const seen = room === 0 ? null : await tools.frames(source.path, room).catch(() => null);
  if (seen === null || seen.moments.length === 0) {
    return { name, kind, parts: room === 0 ? "a video, not looked at" : "a video VENOM could not open", text: "", pictures: [] };
  }
  const length = Number.isFinite(seen.seconds) ? `${momentWords(seen.seconds)} long` : "of unknown length";
  const parts = clip(`a video, ${length}, moments at ${seen.moments.map((moment) => momentWords(moment.at)).join(", ")}`, comprehendLimits.parts);
  return { name, kind, parts, text: "", pictures: seen.moments.map((moment) => moment.picture) };
}

async function seeScans(source: JobSource, room: number, tools: ReadingTools): Promise<{ readonly pictures: string[]; readonly words: string }> {
  if (source.scans.length === 0) {
    return { pictures: [], words: "" };
  }
  const pages = room === 0 ? [] : await tools.scans(source.path, source.scans.slice(0, room)).catch(() => []);
  if (pages.length === 0) {
    return { pictures: [], words: ", scanned pages not seen" };
  }
  return { pictures: pages.map((page) => page.picture), words: `, scanned pages seen: ${pages.map((page) => page.page).join(", ")}` };
}

export function digestKey(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function splitParts(text: string, size: number = digestLimits.part): string[] {
  const parts: string[] = [];
  let current = "";
  for (const line of text.split(/(?<=\n)/u)) {
    let rest = line;
    while (current.length + rest.length > size) {
      if (current !== "") {
        parts.push(current);
        current = "";
        continue;
      }
      parts.push(rest.slice(0, size));
      rest = rest.slice(size);
    }
    current += rest;
  }
  parts.push(current);
  return parts.filter((part) => part.trim() !== "");
}

export function gistText(digests: readonly Digest[], room: number = comprehendLimits.text): string {
  const each = Math.floor(room / Math.max(1, digests.length)) - 1;
  return digests
    .map((digest, index) => clip(`Part ${index + 1} of ${digests.length}: ${digest.gist}${digest.sections.length > 0 ? ` Sections: ${digest.sections.join(", ")}.` : ""}`, each))
    .join("\n")
    .slice(0, room);
}

async function eachTogether<T, R>(items: readonly T[], work: (item: T, index: number) => Promise<R>, width: number = together): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await work(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return results;
}

async function readSource(source: JobSource, room: number, tools: ReadingTools): Promise<{ readonly file: ComprehendFile; readonly parts: readonly string[] }> {
  const { name, kind } = source;
  if (kind === "image") {
    const picture = room === 0 ? null : await tools.shrink(source.path).catch(() => null);
    return { file: { name, kind, parts: picture === null ? "an image VENOM could not open" : "an image", text: "", pictures: picture === null ? [] : [picture] }, parts: [] };
  }
  if (kind === "video") {
    return { file: await watchVideo(source, room, tools), parts: [] };
  }
  const { pictures, words } = await seeScans(source, room, tools);
  const told = (parts: string): string => clip(`${parts}${words}`, comprehendLimits.parts);
  if (source.text.length <= comprehendLimits.text) {
    return { file: { name, kind, parts: told(source.parts), text: source.text, pictures }, parts: [] };
  }
  const all = splitParts(source.text);
  const parts = all.slice(0, digestLimits.parts);
  const digests = await eachTogether(parts, async (text, index) => {
    const key = digestKey(text);
    const known = tools.memory.recall(key);
    if (known !== undefined) {
      return known;
    }
    const digest = await tools.readPart({ name, part: index + 1, of: parts.length, text });
    if (digest !== null) {
      tools.memory.keep(key, digest);
    }
    return digest;
  });
  const read = digests.filter((digest): digest is Digest => digest !== null);
  if (read.length < parts.length) {
    return { file: { name, kind, parts: told(`${source.parts}, only the start read`), text: source.text.slice(0, comprehendLimits.text), pictures }, parts: [] };
  }
  const reach = all.length === parts.length ? "read in full" : `the first ${parts.length} of ${all.length} read`;
  return { file: { name, kind, parts: told(`${source.parts}, ${parts.length} parts, ${reach}`), text: gistText(read), pictures }, parts };
}

export async function readForJob(sources: readonly JobSource[], tools: ReadingTools): Promise<ReadJob> {
  const files: ComprehendFile[] = [];
  const parts = new Map<string, readonly string[]>();
  const taken = sources.slice(0, comprehendLimits.files);
  const rooms = allot(taken.map(wanted));
  for (const [index, source] of taken.entries()) {
    const read = await readSource(source, rooms[index] ?? 0, tools);
    files.push(read.file);
    if (read.parts.length > 0) {
      parts.set(source.name, read.parts);
    }
  }
  return { files, parts };
}

export async function comprehendLooking(asked: JobQuestion, parts: ReadonlyMap<string, readonly string[]>, comprehend: (asked: Omit<ComprehendRequest, "request_id">) => Promise<Comprehended>): Promise<Comprehended> {
  const first = await comprehend({ ...asked, opened: [] });
  if (!first.ok) {
    return first;
  }
  const opened = first.understanding.look
    .flatMap((look): OpenedPart[] => {
      const text = parts.get(look.name)?.[look.part - 1];
      return text === undefined ? [] : [{ name: look.name, part: look.part, text: text.slice(0, comprehendLimits.text) }];
    })
    .slice(0, comprehendLimits.opened);
  if (opened.length === 0) {
    return first;
  }
  const second = await comprehend({ ...asked, opened });
  return second.ok ? second : first;
}
