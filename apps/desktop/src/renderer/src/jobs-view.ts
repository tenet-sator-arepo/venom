import type { Task, TaskStatus } from "@venom/contracts";
import type { Job, ReadResult } from "../../shared/bridge.ts";

export interface JobCard {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly running: boolean;
  readonly percent: number;
  readonly moves: number;
}

const statusWords: Record<TaskStatus, string> = {
  created: "New",
  planned: "Planned",
  running: "Working",
  awaiting_confirmation: "Waiting for you",
  completed: "Done",
  failed: "Did not finish",
  cancelled: "Stopped",
  stopped: "Stopped",
};

const runningStates: ReadonlySet<TaskStatus> = new Set<TaskStatus>(["running", "awaiting_confirmation"]);

export function jobStatusWord(status: TaskStatus): string {
  return statusWords[status];
}

export function jobCard(task: Task): JobCard {
  const named = (task.title ?? task.request_text).trim();
  return {
    id: task.id,
    title: named.length > 0 ? named : "Untitled job",
    status: jobStatusWord(task.status),
    running: runningStates.has(task.status),
    percent: task.progress.percent,
    moves: task.moves,
  };
}

export function jobCards(tasks: readonly Task[], limit = 8): readonly JobCard[] {
  return [...tasks]
    .filter((task) => task.kind === "goal")
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at))
    .slice(0, limit)
    .map(jobCard);
}

export function canHand(text: string): boolean {
  return text.trim().length > 0;
}

export function jobToCard(job: Job): JobCard {
  return { id: job.id, title: job.title, status: "Ready", running: false, percent: 0, moves: 0 };
}

export function bytesWords(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export const talkWaiting = {
  title: "Talk is waiting on your microphone",
  body: "Once the microphone is open, tap the orb and just talk. VENOM watches your screen, takes it in, and saves the job.",
} as const;

export interface ReadCard {
  readonly key: string;
  readonly name: string;
  readonly result: ReadResult;
}

export interface JobActivity {
  readonly key: string;
  readonly at: string;
  readonly text: string;
  readonly state: "done" | "now" | "trouble";
}

export function understoodPercent(found: number, cards: readonly ReadCard[]): number {
  if (found === 0) {
    return 0;
  }
  const understood = new Set(cards.filter((card) => card.result.ok).map((card) => card.name)).size;
  return Math.min(100, Math.round((understood / found) * 100));
}

export function clockWords(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
}

export function latestActivity(list: readonly JobActivity[], next: JobActivity, keep = 4): readonly JobActivity[] {
  const settled = list.map((item) => (item.state === "now" ? { ...item, state: "done" as const } : item));
  return [...settled, next].slice(-keep);
}
