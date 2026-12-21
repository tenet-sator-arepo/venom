import type { Comprehension, Task, TaskStatus } from "@venom/contracts";
import type { Job, JobLine, ReadResult } from "../../shared/bridge.ts";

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
  return { id: job.id, title: job.title, status: "Ready", running: false, percent: job.understanding?.sure ?? 0, moves: 0 };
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

export interface TalkLine extends JobLine {
  readonly key: string;
  readonly local: boolean;
}

export interface InsideBubble {
  readonly key: string;
  readonly tone: "neon" | "gold" | "added";
  readonly icon: "compass" | "file" | "list" | "warning" | "plus";
  readonly text: string;
}

const bubbleWords = 46;

export function shortWords(text: string, limit = bubbleWords): string {
  const clean = text.replace(/\s+/gu, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

export function insideBubbles(understanding: Comprehension | null, notes: readonly string[]): readonly InsideBubble[] {
  const added = notes.slice(-2).map((note, index): InsideBubble => ({ key: `note:${index}:${note}`, tone: "added", icon: "plus", text: shortWords(`Added by you: ${note}`) }));
  if (understanding === null) {
    return added;
  }
  const files = understanding.files.slice(0, 2).map((file): InsideBubble => ({ key: `file:${file.name}`, tone: "neon", icon: "file", text: shortWords(file.name) }));
  const open = understanding.open.slice(0, 2).map((item): InsideBubble => ({ key: `open:${item.question}`, tone: "gold", icon: "warning", text: shortWords(`Still open: ${item.question}`) }));
  const plan: InsideBubble = { key: "plan", tone: "neon", icon: "list", text: `My plan · ${understanding.steps.length} ${understanding.steps.length === 1 ? "step" : "steps"}` };
  const job: InsideBubble = { key: "job", tone: "neon", icon: "compass", text: shortWords(`The job: ${understanding.deliverable}`) };
  return [job, ...files, plan, ...open, ...added].slice(0, 7);
}

export function jobStamp(description: string, paths: readonly string[]): string {
  return [description.trim(), ...paths].join("\n");
}

export function talkToSend(talk: readonly TalkLine[], keep = 20): readonly JobLine[] {
  return talk
    .filter((line) => !line.local)
    .slice(-keep)
    .map(({ speaker, text }) => ({ speaker, text }));
}

export function answerWords(question: string, choice: string): string {
  return `${question.replace(/\?+$/u, "").trim()}: ${choice}`;
}
