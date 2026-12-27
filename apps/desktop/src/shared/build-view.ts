import type { BuildIdea, BuildNeed, BuildRemark } from "@venom/contracts";

export type BuildState = "planning" | "building" | "needs" | "resting" | "stopped" | "done";

export interface BuildPartView {
  readonly name: string;
  readonly result: string;
  readonly done: number;
  readonly total: number;
}

export interface BuildView {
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
  return view.state === "planning" || view.state === "building" || view.state === "needs";
}

export function withBuild(views: readonly BuildView[], next: BuildView): BuildView[] {
  return views.some((view) => view.job === next.job) ? views.map((view) => (view.job === next.job ? next : view)) : [...views, next];
}

export function pageHost(page: string): string {
  return URL.canParse(page) ? new URL(page).hostname.replace(/^www\./u, "") : page;
}
