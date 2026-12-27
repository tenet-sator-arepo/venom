import { buildLimits, type Blueprint, type BuildFact, type BuildRemark, type BuildSource } from "@venom/contracts";
import { splitParts } from "./job-reading.ts";

export interface FullSource {
  readonly name: string;
  readonly text: string;
}

export interface ProvedFacts {
  readonly proved: readonly BuildFact[];
  readonly unproved: readonly BuildFact[];
}

export interface Shelf {
  readonly sources: BuildSource[];
  readonly cut: string[];
}

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const partMark = / \(part \d+ of \d+\)$/u;

export function shelve(sources: readonly FullSource[]): Shelf {
  const shelf: BuildSource[] = [];
  const cut: string[] = [];
  for (const [index, source] of sources.entries()) {
    const parts = splitParts(source.text);
    const room = buildLimits.sources - shelf.length - (sources.length - index - 1);
    const taken = parts.slice(0, Math.max(0, room));
    shelf.push(...taken.map((text, part) => ({ name: parts.length === 1 ? source.name.slice(0, 220) : `${source.name.slice(0, 220)} (part ${part + 1} of ${parts.length})`, text })));
    if (taken.length < parts.length) {
      cut.push(`${source.name}: the first ${taken.length} of ${parts.length} parts`);
    }
  }
  return { sources: shelf, cut };
}

export function proveFacts(facts: readonly BuildFact[], job: string, sources: readonly FullSource[]): ProvedFacts {
  const texts = new Map(sources.map((source) => [source.name.slice(0, 220), plain(source.text)]));
  texts.set("job", plain(job));
  const holds = (fact: BuildFact): boolean => {
    const words = plain(fact.quote);
    return words !== "" && (texts.get(fact.source.replace(partMark, "")) ?? "").includes(words);
  };
  return { proved: facts.filter(holds), unproved: facts.filter((fact) => !holds(fact)) };
}

export function pieceKey(part: number, piece: number): string {
  return `${part}.${piece}`;
}

export function planPaper(blueprint: Blueprint, facts: ProvedFacts, finished: ReadonlyMap<string, string>, stuck: ReadonlyMap<string, string>, unread: readonly string[], dropped: ReadonlySet<string> = new Set()): string {
  const told = (fact: BuildFact, index: number): string => `${index + 1}. ${fact.says}\n   From ${fact.source}: "${fact.quote}"`;
  const parts = blueprint.parts.flatMap((part, partIndex) => [
    `### ${partIndex + 1}. ${part.name}`,
    "",
    part.result,
    "",
    ...part.pieces.map((piece, pieceIndex) => {
      const key = pieceKey(partIndex, pieceIndex);
      const end = finished.get(key) ?? stuck.get(key);
      return `- [${finished.has(key) ? "x" : " "}] ${piece.name}${stuck.has(key) ? " (not solved yet)" : dropped.has(key) ? " (no longer wanted)" : ""}${end === undefined ? "" : `: ${end}`}`;
    }),
    "",
  ]);
  return [
    `# ${blueprint.name}`,
    "",
    "## What VENOM understood",
    "",
    facts.proved.length === 0 ? "Nothing was found word for word in the sources." : facts.proved.map(told).join("\n"),
    "",
    ...(facts.unproved.length === 0 ? [] : ["## Said by the plan, but VENOM did not find these words in your sources, so it does not count them", "", facts.unproved.map(told).join("\n"), ""]),
    ...(unread.length === 0 ? [] : ["## Not read", "", ...unread.map((name) => `- ${name}`), ""]),
    "## How it is built",
    "",
    blueprint.stack,
    "",
    "## How to start it",
    "",
    blueprint.run,
    "",
    "## The work",
    "",
    ...parts,
    ...(blueprint.needs.length === 0 ? [] : ["## Keys it will ask you for", "", ...blueprint.needs.map((need) => `- ${need.name} (${need.key}): ${need.why} ${need.page}`), ""]),
    ...(blueprint.remains.length === 0 ? [] : ["## Outside VENOM's work", "", ...blueprint.remains.map((remark) => `- ${remark.what}: ${remark.why}`), ""]),
  ].join("\n");
}

export function remarksPaper(name: string, run: string, remarks: readonly BuildRemark[]): string {
  return [`# What remains for ${name}`, "", "## How to start it", "", run, "", "## Remarks", "", remarks.length === 0 ? "Nothing remains." : remarks.map((remark) => `- ${remark.what}: ${remark.why}`).join("\n"), ""].join("\n");
}
