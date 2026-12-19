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

export interface ReadingTools {
  readonly shrink: (path: string) => Promise<string | null>;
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

async function readSource(source: JobSource, tools: ReadingTools): Promise<{ readonly file: ComprehendFile; readonly parts: readonly string[] }> {
  const { name, kind } = source;
  if (kind === "image") {
    const picture = await tools.shrink(source.path);
    return { file: { name, kind, parts: picture === null ? "an image VENOM could not open" : "an image", text: "", picture }, parts: [] };
  }
  if (source.text.length <= comprehendLimits.text) {
    return { file: { name, kind, parts: source.parts, text: source.text, picture: null }, parts: [] };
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
    return { file: { name, kind, parts: clip(`${source.parts}, only the start read`, comprehendLimits.parts), text: source.text.slice(0, comprehendLimits.text), picture: null }, parts: [] };
  }
  const reach = all.length === parts.length ? "read in full" : `the first ${parts.length} of ${all.length} read`;
  return { file: { name, kind, parts: clip(`${source.parts}, ${parts.length} parts, ${reach}`, comprehendLimits.parts), text: gistText(read), picture: null }, parts };
}

export async function readForJob(sources: readonly JobSource[], tools: ReadingTools): Promise<ReadJob> {
  const files: ComprehendFile[] = [];
  const parts = new Map<string, readonly string[]>();
  for (const source of sources.slice(0, comprehendLimits.files)) {
    const read = await readSource(source, tools);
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
