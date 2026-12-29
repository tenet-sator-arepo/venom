import type { BuildIdea, BuildNeed, BuildRemark, Task } from "@venom/contracts";
import type { Job } from "../../shared/bridge.ts";
import type { BuildHeld, BuildLive, BuildPartView, BuildStand, BuildState, BuildView, PlanStage } from "../../shared/build-view.ts";
import { nextTime, type JobCalendar } from "../../shared/job-calendar.ts";

export type WorldState = "ready" | "reading" | "working" | "held" | "waiting" | "done" | "unfinished";
export type WorldShape = "twist" | "disc" | "box" | "hex";
export type WorldPlace = "city" | "queue" | "week" | "month";

export interface WorldJob {
  readonly id: string;
  readonly title: string;
  readonly color: string;
  readonly body: string;
  readonly glow: string;
  readonly phase: BuildState | null;
  readonly held: BuildHeld;
  readonly stage: PlanStage | null;
  readonly pieces: number;
  readonly finished: number;
  readonly shape: WorldShape;
  readonly floors: number;
  readonly built: number;
  readonly percent: number;
  readonly state: WorldState;
  readonly when: string;
  readonly line: string;
  readonly live: BuildLive | null;
  readonly stand: BuildStand | null;
  readonly planned: boolean;
  readonly parts: readonly BuildPartView[];
  readonly need: BuildNeed | null;
  readonly remarks: readonly BuildRemark[];
  readonly ideas: readonly BuildIdea[];
  readonly papers: boolean;
  readonly taskId: string | null;
}

export interface WorldSight {
  readonly tasks: ReadonlyMap<string, Task>;
  readonly builds: readonly BuildView[];
  readonly calendar: JobCalendar;
  readonly reading: ReadonlySet<string>;
  readonly now: Date;
  readonly doing: (taskId: string) => string | null;
  readonly asking: (taskId: string) => boolean;
}

export const worldColors = ["#2ee6a8", "#ff5fa8", "#4fb0ff", "#ffb52e", "#b07bff", "#ff7a59"] as const;

export const boxColors = [
  { body: "#00a37a", glow: "#7dffd9" },
  { body: "#ff2566", glow: "#ff9dbd" },
  { body: "#0a7bff", glow: "#4fd2ff" },
  { body: "#ff8a00", glow: "#ffd48a" },
  { body: "#6a35ff", glow: "#c29bff" },
  { body: "#f0461f", glow: "#ffb29b" },
] as const;

export function boxColor(tone: number): { readonly body: string; readonly glow: string } {
  return boxColors[tone % boxColors.length] ?? boxColors[0];
}

export const paceLimits = { slowMs: 45, frames: 40, levels: 3, restMs: 30 } as const;

export class Pace {
  #level = 0;
  #sum = 0;
  #count = 0;

  get level(): number {
    return this.#level;
  }

  add(ms: number): boolean {
    if (ms > 1000 || this.#level === paceLimits.levels - 1) {
      return false;
    }
    this.#sum += ms;
    this.#count += 1;
    if (this.#count < paceLimits.frames) {
      return false;
    }
    const slow = this.#sum / this.#count > paceLimits.slowMs;
    this.#sum = this.#count = 0;
    this.#level += slow ? 1 : 0;
    return slow;
  }
}

export interface Plate {
  readonly x: number;
  readonly y: number;
  readonly wide: number;
  readonly high: number;
}

export function apart(plates: readonly Plate[]): readonly number[] {
  const set: Plate[] = [];
  return plates.map((plate) => {
    let { y } = plate;
    for (let tries = 0; tries < plates.length; tries += 1) {
      const over = set.find((other) => Math.abs(other.x - plate.x) < (other.wide + plate.wide) / 2 + 8 && Math.abs(other.y - y) < (other.high + plate.high) / 2);
      if (over === undefined) {
        break;
      }
      y = over.y - (over.high + plate.high) / 2 - 2;
    }
    set.push({ ...plate, y });
    return y;
  });
}

export function crowdScale(jobs: number): number {
  return jobs <= 1 ? 1 : jobs <= 3 ? 0.84 : 0.72;
}

const shapes: readonly WorldShape[] = ["twist", "disc", "box", "hex"];
const mostFloors = 44;
const usualFloors = 8;
const cityJobs = 9;

const stateWords: Record<WorldState, string> = { ready: "Ready to start", reading: "Reading it", working: "Working now", held: "On hold", waiting: "Waiting for you", done: "Done", unfinished: "Not finished" };

export function isActive(state: WorldState): boolean {
  return state === "working" || state === "held" || state === "waiting";
}

export function shortName(title: string, letters = 24): string {
  return title.length <= letters ? title : `${title.slice(0, letters - 1).trimEnd()}…`;
}

function screenState(job: Job, task: Task | undefined, sight: WorldSight): WorldState {
  const status = task?.status ?? job.last?.status ?? null;
  if (task?.status === "running") {
    return "working";
  }
  if (task?.status === "awaiting_confirmation") {
    return task.asking !== null || sight.asking(task.id) ? "waiting" : "held";
  }
  if (sight.reading.has(job.id)) {
    return "reading";
  }
  return status === null ? "ready" : status === "completed" ? "done" : "unfinished";
}

const buildStates: Record<BuildView["state"], WorldState> = { planning: "working", ready: "ready", asking: "waiting", building: "working", needs: "waiting", resting: "unfinished", stopped: "unfinished", done: "done" };

function screenLine(job: Job, state: WorldState, task: Task | undefined, sight: WorldSight): string {
  if (state === "working" && task !== undefined) {
    return sight.doing(task.id) ?? "Looking at the screen";
  }
  if (state === "waiting") {
    return task?.asking?.question ?? "VENOM waits for your answer";
  }
  if (state === "held") {
    return "On hold. VENOM goes back to it by itself.";
  }
  return state === "reading" ? "VENOM is still reading this job" : (task?.brief ?? job.understanding?.deliverable ?? job.description);
}

export function worldJobs(jobs: readonly Job[], sight: WorldSight): readonly WorldJob[] {
  return jobs.map((job) => {
    const task = job.last === null ? undefined : sight.tasks.get(job.last.task_id);
    const build = job.last === null ? sight.builds.find((view) => view.job === job.id) : undefined;
    const state = build === undefined ? screenState(job, task, sight) : buildStates[build.state];
    const pieces = build?.parts.reduce((total, part) => total + part.total, 0) ?? 0;
    const floors = pieces === 0 ? usualFloors : Math.max(3, Math.min(mostFloors, pieces));
    const percent = state === "done" ? 100 : (build?.percent ?? checked(task) ?? job.last?.percent ?? 0);
    const planned = job.last !== null || build?.state === "ready" || (build?.parts.length ?? 0) > 0;
    const next = nextTime(sight.calendar, job.id, sight.now);
    return {
      id: job.id,
      title: build === undefined || build.parts.length === 0 ? job.title : build.name,
      color: worldColors[job.tone % worldColors.length] ?? worldColors[0],
      ...boxColor(job.tone),
      phase: build?.state ?? null,
      held: build?.held ?? "no",
      stage: build?.stage ?? null,
      pieces: pieces === 0 ? usualFloors : pieces,
      finished: build?.parts.reduce((total, part) => total + part.done, 0) ?? 0,
      shape: shapes[job.tone % shapes.length] ?? "box",
      floors,
      built: state === "done" ? floors : Math.min(floors - 1, Math.floor((percent / 100) * floors)),
      percent,
      state,
      when: !isActive(state) && state !== "done" && next !== null ? next : state === "working" && percent > 0 ? `${percent}% built` : state === "ready" ? (planned ? "The plan is ready" : "No plan yet") : stateWords[state],
      line: build?.line ?? screenLine(job, state, task, sight),
      live: build?.live ?? null,
      stand: build?.stand ?? null,
      planned,
      parts: build?.parts ?? [],
      need: build?.need ?? null,
      remarks: build?.remarks ?? [],
      ideas: build?.ideas ?? [],
      papers: (build?.parts.length ?? 0) > 0,
      taskId: job.last?.task_id ?? null,
    };
  });
}

function checked(task: Task | undefined): number | null {
  if (task === undefined || task.checklist.length === 0) {
    return null;
  }
  return Math.round((task.checklist.filter((step) => step.state === "done").length / task.checklist.length) * 100);
}

export function cityOf(jobs: readonly WorldJob[], picked: string | null): readonly WorldJob[] {
  const first = jobs.slice(0, cityJobs);
  const chosen = jobs.find((job) => job.id === picked);
  return chosen === undefined || first.includes(chosen) ? first : [...first.slice(0, cityJobs - 1), chosen];
}
