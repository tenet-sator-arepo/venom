import type { BuildView, LiveAct, PlannedBy, PlanStage } from "../../shared/build-view.ts";
import { isActive, type WorldJob } from "./world-view.ts";

export type BoxPress = "start" | "guide" | "watch" | "show" | "folder";
export type KeyTone = "go" | "wait" | "still";

export interface BoxKey {
  readonly word: string;
  readonly press: BoxPress | null;
  readonly tone: KeyTone;
}

export interface PlanThing {
  readonly name: string;
  readonly percent: number;
}

export const boxesAtOnce = 3;

const things = ["Your words", "Sources", "Computer", "Facts", "Parts", "Pieces"] as const;
const lastSure = 97;

const key = (word: string, press: BoxPress | null, tone: KeyTone = press === null ? "still" : "go"): BoxKey => ({ word, press, tone });

export function boxKey(job: WorldJob): BoxKey {
  if (job.need !== null) {
    return key("Get the key", "guide", "wait");
  }
  if (job.phase === "asking") {
    return key("Choose", null, "wait");
  }
  if (job.phase === "planning") {
    return key(job.papers ? "Adding" : "Planning", null);
  }
  if (job.phase === "building") {
    return job.held === "no" ? key("Working", "show") : key("Paused", "show", "wait");
  }
  if (job.phase === null && isActive(job.state)) {
    return key("Watch", "watch");
  }
  if (job.state === "done") {
    return job.papers ? key("Open", "folder") : key("Do it again", "start");
  }
  return key(!job.planned ? "Plan" : job.state === "ready" ? "Start" : "Continue", "start");
}

const closer = (ms: number, usualMs: number): number => Math.min(lastSure, Math.round(100 * (1 - Math.exp((-2.2 * Math.max(0, ms)) / usualMs))));

export function planThings(stage: PlanStage | null, now: number): readonly PlanThing[] {
  if (stage === null) {
    return [];
  }
  const spent = now - stage.began;
  const by = {
    0: [closer(spent, 3000), closer(spent, 12_000), 0, 0, 0, 0],
    1: [100, 100, closer(spent, 9000) * 0.6, 0, 0, 0],
    2: [100, 100, 60 + closer(spent, 25_000) * 0.38, 0, 0, 0],
    3: [100, 100, 100, closer(spent, 90_000), closer(spent - 20_000, 140_000), closer(spent - 45_000, 180_000)],
  }[stage.at];
  return things.map((name, index) => ({ name, percent: Math.round(by[index] ?? 0) }));
}

export function planPercent(parts: readonly PlanThing[]): number {
  return parts.length === 0 ? 0 : Math.min(lastSure, Math.round(parts.reduce((sum, part) => sum + part.percent, 0) / parts.length));
}

export function addingPercent(began: number, now: number): number {
  return closer(now - began, 60_000);
}

export function boxPercent(job: WorldJob, now: number): number | null {
  if (job.phase === "planning" && !job.papers) {
    return planPercent(planThings(job.stage, now));
  }
  return job.percent > 0 || (isActive(job.state) && job.phase !== "planning") || (job.state === "unfinished" && job.planned) ? job.percent : null;
}

export function leafOf(jobs: readonly { readonly id: string }[], id: string | null): number {
  return Math.floor(Math.max(0, jobs.findIndex((job) => job.id === id)) / boxesAtOnce);
}

export function nextLeaf(leaf: number, count: number): { readonly leaf: number; readonly words: string } | null {
  if (count <= boxesAtOnce) {
    return null;
  }
  const rest = count - (leaf + 1) * boxesAtOnce;
  return rest > 0 ? { leaf: leaf + 1, words: `Next ${Math.min(rest, boxesAtOnce)}` } : { leaf: 0, words: `First ${boxesAtOnce}` };
}

export interface CoverNow {
  readonly act: LiveAct;
  readonly word: string;
  readonly detail: string;
}

const actNames: Record<LiveAct, string> = { think: "Thinking", read: "Reading", write: "Writing", run: "Running", look: "Looking" };

export function coverNow(build: BuildView): CoverNow {
  const step = build.live?.steps.find((one) => one.state === "now");
  const act = step?.act ?? "think";
  const words = step === undefined || act === "think" ? (build.live?.piece ?? build.line) : step.words.replace(/^(?:Write|Change|Read|Run|Look at|Show you|Install) /u, "");
  const { held } = build;
  return held === "yes" ? { act, word: "Paused. Your turn", detail: "It goes on from the same step" } : held === "soon" ? { act, word: "Pausing", detail: `After this step: ${words}` } : { act, word: actNames[act], detail: words };
}

export function miniWords(build: BuildView): string {
  switch (build.state) {
    case "building":
      return build.held === "no" ? "Working" : "Paused";
    case "asking":
      return "Asks you";
    case "needs":
      return "Needs a key";
    case "done":
      return "Done";
    default:
      return "Stopped";
  }
}

export const plannedWords: Record<PlannedBy, string> = { plan: "your plan for today", queue: "your queue" };

export function spentWords(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
