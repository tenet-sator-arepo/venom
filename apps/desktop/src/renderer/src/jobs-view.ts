import type { Comprehension, Task, TaskStatus } from "@venom/contracts";
import type { JobLine } from "../../shared/bridge.ts";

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


export const talkWaiting = {
  title: "Talk is waiting on your microphone",
  body: "Once the microphone is open, tap the orb and just talk. VENOM watches your screen, takes it in, and saves the job.",
} as const;

export interface JobActivity {
  readonly key: string;
  readonly at: string;
  readonly text: string;
  readonly state: "done" | "now" | "trouble";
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

export function jobStamp(description: string, paths: readonly string[]): string {
  return [description.trim(), ...paths].join("\n");
}

export const thinkWaits = { typing: 2000, pasted: 300, sources: 400 } as const;

const pastedLetters = 20;

export function wasPasted(before: string, after: string): boolean {
  return after.length - before.length >= pastedLetters;
}

export function steadySure(before: Comprehension | null, next: Comprehension, onlyMore: boolean): Comprehension {
  if (before === null || !onlyMore || next.sure >= before.sure) {
    return next;
  }
  const gaps = (seen: Comprehension) => seen.open.length + seen.missing.length;
  return gaps(next) > gaps(before) ? next : { ...next, sure: before.sure };
}

export function thinkDelay({ desc, current, tried, thinking, pasted }: { readonly desc: string; readonly current: string; readonly tried: string; readonly thinking: boolean; readonly pasted: boolean }): number | null {
  if (!canHand(desc) || thinking || current === tried) {
    return null;
  }
  const job = desc.trim();
  return tried === job || tried.startsWith(`${job}\n`) ? thinkWaits.sources : pasted ? thinkWaits.pasted : thinkWaits.typing;
}

export function countTo(from: number, to: number, passed: number, whole: number): number {
  const part = Math.min(1, Math.max(0, passed / whole));
  return Math.round(from + (to - from) * (1 - (1 - part) ** 3));
}

export function talkToSend(talk: readonly TalkLine[], keep = 20): readonly JobLine[] {
  return talk
    .filter((line) => !line.local)
    .slice(-keep)
    .map(({ speaker, text }) => ({ speaker, text }));
}

const addedMark = "Add this: ";

export function addedWords(text: string): string {
  return `${addedMark}${text}`;
}

export function keptWords(talk: readonly TalkLine[], keep: number): readonly string[] {
  const said = talk.flatMap(({ speaker, text }) => (speaker === "user" ? [text.startsWith(addedMark) ? text.slice(addedMark.length) : text] : []));
  return said.filter((text, index) => said.lastIndexOf(text) === index).slice(-keep);
}

export function answerWords(question: string, choice: string): string {
  return `${question.replace(/\?+$/u, "").trim()}: ${choice}`;
}
