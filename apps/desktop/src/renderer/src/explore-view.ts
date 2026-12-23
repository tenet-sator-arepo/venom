import type { Comprehension, Skill } from "@venom/contracts";
import type { ExploredKind, ExploredSource } from "../../shared/bridge.ts";

export type RowState = "waiting" | "working" | "ready" | "trouble";

export interface ExploreRow {
  readonly id: string;
  readonly entry: string;
  readonly state: RowState;
  readonly source: ExploredSource | null;
  readonly reason: string | null;
}

export type ExploreTab = "all" | "folder" | "page" | "video";

export type Tone = "video" | "page" | "folder" | "file" | "venom" | "skill";

export const searchesPerJob = 3;

export const tabs: readonly { readonly id: ExploreTab; readonly label: string }[] = [
  { id: "all", label: "All" },
  { id: "folder", label: "Folders" },
  { id: "page", label: "Web pages" },
  { id: "video", label: "Videos" },
];

const kindTone: Record<ExploredKind, Tone> = { video: "video", page: "page", folder: "folder", file: "file", search: "venom" };

export function toneOf(kind: ExploredKind): Tone {
  return kindTone[kind];
}

export function rowTone(row: ExploreRow): Tone {
  return row.source === null ? guessTone(row.entry) : toneOf(row.source.kind);
}

function guessTone(entry: string): Tone {
  if (/youtu\.?be/iu.test(entry)) {
    return "video";
  }
  if (/https?:\/\//iu.test(entry)) {
    return "page";
  }
  return /^"?(?:[a-z]:[\\/]|\\\\|\/)/iu.test(entry.trim()) ? "folder" : "venom";
}

export function shownRows(rows: readonly ExploreRow[], tab: ExploreTab): readonly ExploreRow[] {
  if (tab === "all") {
    return rows;
  }
  return rows.filter((row) => {
    const tone = rowTone(row);
    return tab === "folder" ? tone === "folder" || tone === "file" : tone === tab;
  });
}

export function stateWords(row: ExploreRow): string {
  if (row.state === "waiting") {
    return "Waiting";
  }
  if (row.state === "trouble") {
    return "Couldn't";
  }
  const tone = rowTone(row);
  if (row.state === "working") {
    return tone === "video" ? "Watching" : tone === "venom" ? "Searching" : tone === "page" ? "Reading" : "Looking";
  }
  return tone === "video" ? "Watched" : tone === "venom" ? "Searched" : tone === "folder" ? "Found" : "Read";
}

export function readyKeys(rows: readonly ExploreRow[]): string[] {
  return rows.flatMap((row) => (row.state === "ready" && row.source !== null && (row.source.kind === "video" || row.source.kind === "page") ? [row.source.key] : []));
}

export function readyPaths(rows: readonly ExploreRow[]): string[] {
  return [...new Set(rows.flatMap((row) => (row.state === "ready" && row.source !== null ? row.source.paths : [])))];
}

export function rowCounts(rows: readonly ExploreRow[]): { readonly sources: number; readonly ready: number; readonly trouble: number } {
  return {
    sources: rows.filter((row) => row.source?.kind !== "search").length,
    ready: rows.filter((row) => row.state === "ready" && row.source?.kind !== "search").length,
    trouble: rows.filter((row) => row.state === "trouble").length,
  };
}

function isEntry(row: ExploreRow, entry: string): boolean {
  const wanted = entry.trim().toLowerCase();
  return row.entry.trim().toLowerCase() === wanted || row.source?.ref.toLowerCase() === wanted;
}

export function sameEntry(rows: readonly ExploreRow[], entry: string): boolean {
  return rows.some((row) => row.state !== "trouble" && isEntry(row, entry));
}

export function withoutFailed(rows: readonly ExploreRow[], entry: string): readonly ExploreRow[] {
  return rows.filter((row) => row.state !== "trouble" || !isEntry(row, entry));
}

export function seconds(at: string): number | null {
  const parts = at.trim().split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !/^\d+$/u.test(part))) {
    return null;
  }
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

export function momentPlace(at: string, length: string | null): number | null {
  const when = seconds(at);
  const whole = length === null ? null : seconds(length);
  if (when === null || whole === null || whole <= 0) {
    return null;
  }
  return Math.min(100, Math.max(0, (when / whole) * 100));
}

export interface StepTag {
  readonly tone: Tone;
  readonly label: string;
}

function nameMatches(source: ExploredSource, name: string): boolean {
  return source.name === name || source.ref === name || source.paths.some((path) => path.split(/[\\/]/u).pop() === name);
}

export function sourceFor(rows: readonly ExploreRow[], name: string): ExploredSource | null {
  return rows.find((row) => row.source !== null && nameMatches(row.source, name))?.source ?? null;
}

export function stepTags(understanding: Comprehension, rows: readonly ExploreRow[], step: number): readonly StepTag[] {
  return understanding.sources
    .filter((source) => source.step === step)
    .slice(0, 3)
    .map((from): StepTag => {
      const found = sourceFor(rows, from.name);
      const tone = found === null ? "file" : toneOf(found.kind);
      const short = (found?.title ?? from.name).split(/[\\/]/u).pop() ?? from.name;
      return { tone, label: from.at !== "" ? `▶ ${from.at}` : short.length > 18 ? `${short.slice(0, 17)}…` : short };
    });
}

export function stepsOfMoment(understanding: Comprehension | null, source: ExploredSource, at: string): readonly number[] {
  if (understanding === null) {
    return [];
  }
  return understanding.sources.filter((from) => from.at === at && nameMatches(source, from.name)).map((from) => from.step);
}

export function skillsInUse(skills: readonly Skill[], rows: readonly ExploreRow[]): readonly Skill[] {
  const refs = new Set(rows.flatMap((row) => (row.source === null ? [] : [row.source.ref])));
  return skills.filter((skill) => skill.sources.some((source) => refs.has(source.ref)));
}

export interface Orbit {
  readonly key: string;
  readonly tone: Tone;
  readonly label: string;
  readonly note: string;
}

export function orbits(rows: readonly ExploreRow[], understanding: Comprehension | null): readonly Orbit[] {
  const job: Orbit[] = understanding === null ? [] : [{ key: "job", tone: "venom", label: "The job", note: understanding.sureness === null ? `${understanding.sure}%` : `${understanding.sureness.job}%` }];
  const sources = rows
    .filter((row) => row.state === "ready" && row.source !== null && row.source.kind !== "search")
    .map((row): Orbit => {
      const source = row.source as ExploredSource;
      const label = source.title.length > 22 ? `${source.title.slice(0, 21)}…` : source.title;
      const note = source.kind === "video" ? (source.length ?? "video") : source.kind === "folder" ? `${source.paths.length} files` : source.kind === "page" ? (source.ref.split("/")[2]?.replace(/^www\./u, "") ?? "page") : "file";
      return { key: source.key, tone: toneOf(source.kind), label, note };
    });
  return [...job, ...sources].slice(0, 7);
}
