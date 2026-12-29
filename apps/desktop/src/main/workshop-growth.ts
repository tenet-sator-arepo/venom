import { buildLimits, jobLimits, type Blueprint, type BuildFact, type BuildNeed, type BuildPart, type JobBrief } from "@venom/contracts";
import { pieceKey, proveFacts } from "./workshop-papers.ts";

export interface Proposal {
  readonly what: string;
  readonly why: string;
  readonly answer: "open" | "yes" | "no";
}

export interface Growing {
  blueprint: Blueprint;
  proved: BuildFact[];
  unproved: BuildFact[];
  needs: BuildNeed[];
  readonly finished: Record<string, string>;
  readonly stuck: Record<string, string>;
  dropped: string[];
  proposals: Proposal[];
}

export interface HerWords {
  readonly words: string;
  readonly added: readonly string[];
  readonly notes: readonly string[];
  readonly heard: readonly string[];
}

const clip = (text: string, limit: number): string => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const taskRoom = 260;
const factRoom = 60;
const oldestFacts = 40;
const heardKept = 20;
const partOfJob = "The goal is one part of a bigger job. Do only the goal, and never the rest of the job. What follows are her own words for the whole job, oldest first: keep to every choice in them, such as the account, names, places and numbers, and never ask her for something they already answer.";

export function proposalsOf({ ideas }: Pick<Blueprint, "ideas">): Proposal[] {
  return ideas.map(({ what, why }) => ({ what, why, answer: "open" }));
}

export function underway(state: Growing): string {
  const { blueprint, finished, stuck, dropped, proved, needs, proposals } = state;
  const stateOf = (key: string): string => (finished[key] !== undefined ? "finished" : dropped.includes(key) ? "no longer wanted" : stuck[key] !== undefined ? "not solved yet" : "not finished");
  const parts = blueprint.parts.flatMap((part, partIndex) => [
    `${partIndex + 1}. ${part.name}: ${part.result}`,
    ...part.pieces.map((piece, index) => `${partIndex + 1}.${index + 1} [${stateOf(pieceKey(partIndex, index))}] ${piece.name}: ${clip(piece.task, taskRoom)}`),
  ]);
  return clip(
    [
      `Name: ${blueprint.name}`,
      `Stack: ${blueprint.stack}`,
      `How it is started: ${blueprint.run}`,
      "Parts and pieces:",
      ...parts,
      `Keys: ${needs.map((need) => need.key).join(", ") || "none"}`,
      "Already proposed to her:",
      ...proposals.map(({ what, answer }) => `- ${what} (${answer === "open" ? "not answered yet" : `she said ${answer}`})`),
      "Facts:",
      ...proved.map((fact) => `- ${fact.says}`),
    ].join("\n"),
    buildLimits.underway,
  );
}

export function grow(state: Growing, change: Blueprint, words: string, job: string): BuildPart[] {
  const { proved, unproved } = proveFacts(change.facts, `${job}\n${words}`, []);
  const known = new Set(state.needs.map((need) => need.key));
  const asked = new Set(state.proposals.map((proposal) => proposal.what.toLowerCase()));
  const unwanted = change.drop.flatMap((number) => {
    const [part = 0, piece = 0] = number.split(".").map(Number);
    const key = pieceKey(part - 1, piece - 1);
    return state.blueprint.parts[part - 1]?.pieces[piece - 1] === undefined || state.finished[key] !== undefined ? [] : [key];
  });
  state.dropped = [...new Set([...state.dropped, ...unwanted])];
  state.proved = [...state.proved, ...proved];
  state.unproved = [...state.unproved, ...unproved];
  state.needs = [...state.needs, ...change.needs.filter((need) => !known.has(need.key))].slice(0, buildLimits.needs * 2);
  state.proposals = [...state.proposals, ...proposalsOf(change).filter((proposal) => !asked.has(proposal.what.toLowerCase()))];
  state.blueprint = { ...state.blueprint, stack: change.stack, run: change.run, parts: [...state.blueprint.parts, ...change.parts], needs: state.needs, remains: [...state.blueprint.remains, ...change.remains] };
  return change.parts;
}

export function together(adds: readonly string[]): string[] {
  const taken: string[] = [];
  let room: number = buildLimits.adding;
  for (const words of adds) {
    room -= words.length + (taken.length === 0 ? 0 : 2);
    if (room < 0 && taken.length > 0) {
      break;
    }
    taken.push(words);
  }
  return taken;
}

export function factsToTell(facts: readonly BuildFact[]): string[] {
  const told = facts.length <= factRoom ? facts : [...facts.slice(0, oldestFacts), ...facts.slice(oldestFacts - factRoom)];
  return told.map((fact) => fact.says);
}

export function jobWords(words: string, added: readonly string[]): string {
  if (added.length === 0) {
    return words;
  }
  const later: string[] = [];
  let room = 1800;
  for (const line of added.toReversed()) {
    room -= line.length + 3;
    if (room < 0 && later.length > 0) {
      break;
    }
    later.unshift(`- ${clip(line, 1700)}`);
  }
  const tail = `\n\nShe added later, and the newest words win:\n${later.join("\n")}`;
  return `${clip(words, buildLimits.job - tail.length)}${tail}`;
}

export function hearing(heard: readonly string[], words: string): string[] {
  return [...heard.filter((line) => line !== words), words].slice(-heardKept);
}

export function herNotes({ notes, heard }: Pick<HerWords, "notes" | "heard">): string {
  const kept: string[] = [];
  let room: number = buildLimits.notes;
  for (const line of [...notes, ...heard].toReversed()) {
    const told = `- ${clip(line.trim(), jobLimits.note * 2)}`;
    room -= told.length + 1;
    if (room < 0) {
      break;
    }
    kept.unshift(told);
  }
  return kept.join("\n");
}

function inNotes(text: string): string[] {
  const words = text.replace(/\s+/gu, " ").trim();
  return words.match(new RegExp(`\\S.{0,${jobLimits.note - 2}}(?=\\s|$)|\\S{1,${jobLimits.note}}`, "gu")) ?? [];
}

export function screenBrief({ words, added, notes, heard }: HerWords): JobBrief {
  const first = inNotes(words).slice(0, jobLimits.notes / 2);
  const later = [...notes, ...added, ...heard].flatMap(inNotes).slice(-(jobLimits.notes - 1 - first.length));
  return { plan: [], deliverable: null, notes: [partOfJob, ...first, ...later], sources: [] };
}
