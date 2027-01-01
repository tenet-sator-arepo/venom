import type { BuildIdea, BuildNeed, BuildRemark, SetupGet, SetupWay, Task, TaskMove } from "@venom/contracts";

export type BuildState = "planning" | "ready" | "asking" | "building" | "needs" | "resting" | "stopped" | "done";

export interface BuildPartView {
  readonly name: string;
  readonly result: string;
  readonly done: number;
  readonly total: number;
}

export type LiveAct = "think" | "read" | "write" | "run" | "look";
export type BuildHeld = "no" | "soon" | "yes";

export interface PlanStage {
  readonly at: 0 | 1 | 2 | 3;
  readonly began: number;
}

export interface LiveStep {
  readonly act: LiveAct;
  readonly words: string;
  readonly state: "done" | "failed" | "now" | "next";
}

export interface BuildLive {
  readonly piece: string;
  readonly began: number;
  readonly steps: readonly LiveStep[];
  readonly printed: string;
  readonly front: boolean;
  readonly hands: string | null;
}

export type BuildAsk =
  | { readonly kind: "setup"; readonly have: readonly string[]; readonly ways: readonly SetupWay[]; readonly gets: readonly SetupGet[] }
  | { readonly kind: "get"; readonly get: SetupGet };

export interface BuildChoice {
  readonly way: string | null;
  readonly gets: readonly string[];
  readonly front: boolean;
}

export interface BuildStand {
  readonly done: number;
  readonly total: number;
  readonly at: string | null;
  readonly step: number;
  readonly next: string | null;
  readonly checked: string | null;
}

export interface PlannedPiece {
  readonly name: string;
  readonly task: string;
  readonly state: "done" | "now" | "next" | "stuck";
}

export interface BuildPlan {
  readonly name: string;
  readonly stack: string;
  readonly parts: readonly { readonly name: string; readonly result: string; readonly pieces: readonly PlannedPiece[] }[];
  readonly needs: readonly string[];
  readonly remains: readonly BuildRemark[];
}

export interface BuildView {
  readonly held: BuildHeld;
  readonly stage: PlanStage | null;
  readonly stand: BuildStand | null;
  readonly live: BuildLive | null;
  readonly ask: BuildAsk | null;
  readonly job: string;
  readonly name: string;
  readonly state: BuildState;
  readonly percent: number;
  readonly line: string;
  readonly folder: string;
  readonly facts: number;
  readonly unproved: number;
  readonly parts: readonly BuildPartView[];
  readonly need: BuildNeed | null;
  readonly remarks: readonly BuildRemark[];
  readonly trouble: string | null;
  readonly ideas: readonly BuildIdea[];
}

export type BuildPaper = "folder" | "plan" | "remarks";
export type KeyStep = "page" | "place" | "finished";
export type BuildAnswer = { readonly ok: true } | { readonly ok: false; readonly reason: string };

export function isBuilding(view: BuildView): boolean {
  return view.state === "planning" || view.state === "asking" || view.state === "building" || view.state === "needs";
}

export type CoverSize = "full" | "mini";
export type CoverAct = "hold" | "resume" | "aside" | "corner" | "open" | "stop" | "touch" | "leave" | "begin" | "skip";
export type PlannedBy = "plan" | "queue";

export interface CoverNotice {
  readonly size: "notice";
  readonly tone: number;
  readonly name: string;
  readonly build: BuildView | null;
  readonly until: number;
  readonly ends: number;
  readonly lasts: number;
}

export interface CoverHands {
  readonly task: Task;
  readonly moves: readonly TaskMove[];
}

export interface CoverView {
  readonly size: CoverSize;
  readonly tone: number;
  readonly build: BuildView;
  readonly hands: CoverHands | null;
  readonly by: PlannedBy | null;
}

export type CoverShown = CoverView | CoverNotice;

export function withBuild(views: readonly BuildView[], next: BuildView): BuildView[] {
  return views.some((view) => view.job === next.job) ? views.map((view) => (view.job === next.job ? next : view)) : [...views, next];
}

export function pageHost(page: string): string {
  return URL.canParse(page) ? new URL(page).hostname.replace(/^www\./u, "") : page;
}
