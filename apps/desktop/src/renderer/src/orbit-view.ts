import type { Task } from "@venom/contracts";
import type { Job } from "../../shared/bridge.ts";
import { dayNames, nextWork, type JobPlan } from "../../shared/job-plan.ts";

export type OrbitState = "ready" | "reading" | "working" | "held" | "waiting" | "done" | "unfinished";

export interface OrbitJob {
  readonly id: string;
  readonly title: string;
  readonly tone: number;
  readonly state: OrbitState;
  readonly percent: number | null;
  readonly when: string;
  readonly line: string;
  readonly taskId: string | null;
}

export interface OrbitSight {
  readonly tasks: ReadonlyMap<string, Task>;
  readonly plan: JobPlan;
  readonly reading: ReadonlySet<string>;
  readonly now: Date;
  readonly doing: (taskId: string) => string | null;
  readonly asking: (taskId: string) => boolean;
}

export const center = 310;
export const track = 232;

const active: ReadonlySet<OrbitState> = new Set<OrbitState>(["working", "held", "waiting"]);

export function isActive(state: OrbitState): boolean {
  return active.has(state);
}

function turnOf(hour: number): number {
  return ((hour - 12) / 24) * 2 * Math.PI - Math.PI / 2;
}

export function spotAt(hour: number, radius: number): readonly [number, number] {
  const turn = turnOf(hour);
  return [center + radius * Math.cos(turn), center + radius * Math.sin(turn)];
}

export function arcPath(from: number, to: number, radius: number, backwards = false): string {
  const [startX, startY] = spotAt(backwards ? to : from, radius);
  const [endX, endY] = spotAt(backwards ? from : to, radius);
  return `M${startX.toFixed(2)} ${startY.toFixed(2)}A${radius} ${radius} 0 ${to - from > 12 ? 1 : 0} ${backwards ? 0 : 1} ${endX.toFixed(2)} ${endY.toFixed(2)}`;
}

export function hourAt(x: number, y: number): number {
  return (((Math.atan2(y, x) + Math.PI / 2) / (2 * Math.PI)) * 24 + 36) % 24;
}

export function halfHour(hour: number): number {
  return Math.round(hour * 2) / 2;
}

export function hourWords(hour: number): string {
  return `${Math.floor(hour)}:${hour % 1 === 0 ? "00" : "30"}`;
}

export function hoursWords(hours: number): string {
  return hours === 0 ? "Rest" : `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

export function shortTitle(title: string, letters: number): string {
  return title.length <= letters ? title : letters < 4 ? "" : `${title.slice(0, letters - 1).trimEnd()}…`;
}

export function wheelShift(place: number, rows: number): number {
  const middle = (Math.min(rows, 6) - 1) / 2;
  return Math.min(72, Math.round((place - middle) ** 2 * 11));
}

function stateOf(job: Job, task: Task | undefined, sight: OrbitSight): OrbitState {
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

function whenWords(job: Job, { plan, now }: OrbitSight): string | null {
  const next = nextWork(plan, job.id, now);
  if (next === null) {
    return null;
  }
  return `${next.days === 0 ? "Today" : next.days === 1 ? "Tomorrow" : next.days < 7 ? dayNames[next.day] : `Next ${dayNames[next.day]}`} ${hourWords(next.start)}`;
}

function checkedPercent(task: Task): number | null {
  const done = task.checklist.filter((step) => step.state === "done").length;
  return task.checklist.length === 0 ? null : Math.round((done / task.checklist.length) * 100);
}

function lineOf(job: Job, state: OrbitState, task: Task | undefined, sight: OrbitSight): string {
  switch (state) {
    case "working":
      return task === undefined ? "Working" : (sight.doing(task.id) ?? "Looking at the screen");
    case "waiting":
      return task?.asking?.question ?? "VENOM waits for your answer";
    case "held":
      return "On hold. VENOM goes back to it by itself.";
    case "unfinished":
      return task?.brief ?? "It did not finish. Carry on when you like.";
    case "reading":
      return "VENOM is still reading this job";
    case "done":
      return task?.brief ?? job.understanding?.deliverable ?? job.description;
    case "ready":
      return job.understanding?.deliverable ?? job.description;
  }
}

const stateWords: Record<Exclude<OrbitState, "ready">, string> = {
  reading: "Reading it",
  working: "Working now",
  held: "On hold",
  waiting: "Waiting for you",
  done: "Done",
  unfinished: "Did not finish",
};

export function orbitJobs(jobs: readonly Job[], sight: OrbitSight): readonly OrbitJob[] {
  const seen = jobs.map((job) => {
    const task = job.last === null ? undefined : sight.tasks.get(job.last.task_id);
    const state = stateOf(job, task, sight);
    return { job, task, state, planned: whenWords(job, sight) };
  });
  const line = seen.filter(({ state, planned }) => state === "ready" && planned === null).map(({ job }) => job.id).reverse();
  return seen.map(({ job, task, state, planned }) => {
    const place = line.indexOf(job.id);
    const waiting = place === 0 ? "Next in line" : `Number ${place + 1} in line`;
    return {
      id: job.id,
      title: job.title,
      tone: job.tone,
      state,
      percent: isActive(state) && task !== undefined ? checkedPercent(task) : null,
      when: isActive(state) || state === "reading" ? stateWords[state as Exclude<OrbitState, "ready">] : (planned ?? (state === "ready" ? waiting : stateWords[state])),
      line: lineOf(job, state, task, sight),
      taskId: job.last?.task_id ?? null,
    };
  });
}

export function startWords(state: OrbitState): string {
  return state === "unfinished" ? "Carry on" : state === "done" ? "Do it again" : "Start";
}
