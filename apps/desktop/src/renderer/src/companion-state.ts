import type { GoalQuestion, Message, PauseStage, StuckBrain, Task, TaskMove } from "@venom/contracts";
import type { Answer } from "./conversation.ts";
import { heldJobs } from "./tasks-state.ts";

export type CompanionView =
  | { readonly kind: "hidden" }
  | { readonly kind: "ready"; readonly last: Task | null; readonly talk: Talk | null }
  | { readonly kind: "working"; readonly task: Task; readonly doing: string | null; readonly move: TaskMove | null; readonly held: Task | null; readonly talk: Talk | null }
  | { readonly kind: "confirm"; readonly task: Task; readonly move: TaskMove; readonly title: string; readonly website: boolean }
  | { readonly kind: "ask"; readonly task: Task; readonly question: GoalQuestion }
  | { readonly kind: "stuck"; readonly task: Task; readonly question: GoalQuestion; readonly stuck: StuckBrain }
  | { readonly kind: "pause"; readonly task: Task; readonly question: GoalQuestion; readonly stage: PauseStage }
  | { readonly kind: "waiting"; readonly task: Task };

export interface Talk {
  readonly asked: Message;
  readonly reply: Message | null;
  readonly writing: string | null;
  readonly failure: string | null;
}

const openStatuses: ReadonlySet<Task["status"]> = new Set(["created", "running", "awaiting_confirmation"]);
const endedStatuses: ReadonlySet<Task["status"]> = new Set(["completed", "failed", "stopped", "cancelled"]);
const saidShown = 4;

function newest(tasks: Iterable<Task>, deviceId: string, wanted: ReadonlySet<Task["status"]>): Task | null {
  let found: Task | null = null;
  for (const task of tasks) {
    if (task.kind === "goal" && task.target_device_id === deviceId && wanted.has(task.status) && (found === null || task.created_at > found.created_at)) {
      found = task;
    }
  }
  return found;
}

function hostOf(address: string): string {
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`;
  return URL.canParse(candidate) ? new URL(candidate).host.replace(/^www\./, "") : address;
}

export function confirmTitle(move: TaskMove): string {
  if (move.move.name === "open" && move.move.open !== null) {
    return `Open ${hostOf(move.move.open)}?`;
  }
  const intent = move.intent.replace(/[.!]+$/, "");
  return `${intent}?`;
}

export function saidDuring(messages: readonly Message[], task: Task): readonly Message[] {
  const said = messages.filter((message) => message.created_at > task.created_at && message.task_id === null && message.document === null && (message.speaker === "user" || message.kind === "text"));
  return said.slice(-saidShown);
}

export function lastTalk(messages: readonly Message[], answers: ReadonlyMap<string, Answer>, tasks: readonly Task[]): Talk | null {
  const asked = messages.findLast((message) => message.speaker === "user");
  if (asked === undefined || tasks.some((task) => task.created_at >= asked.created_at || (task.kind === "goal" && asked.created_at <= task.updated_at))) {
    return null;
  }
  const after = messages.filter((message) => message.speaker === "venom" && message.created_at >= asked.created_at);
  if (after.some((message) => message.task_id !== null)) {
    return null;
  }
  const answer = [...answers.values()].find((item) => item.askedId === asked.id);
  return { asked, reply: after[0] ?? null, writing: answer === undefined || answer.text.length === 0 ? null : answer.text, failure: answer?.failure ?? null };
}

export function talkDuring(messages: readonly Message[], answers: ReadonlyMap<string, Answer>, task: Task): Talk | null {
  const asked = messages.findLast((message) => message.speaker === "user");
  if (asked === undefined || asked.created_at <= task.created_at) {
    return null;
  }
  const answer = [...answers.values()].find((item) => item.askedId === asked.id);
  const reply = messages.find((message) => message.speaker === "venom" && message.task_id === null && message.created_at >= asked.created_at) ?? null;
  return { asked, reply, writing: answer === undefined || answer.text.length === 0 ? null : answer.text, failure: answer?.failure ?? null };
}

export function companionView(
  tasks: Iterable<Task>,
  moves: (taskId: string) => readonly TaskMove[],
  deviceId: string,
  talk: (tasks: readonly Task[]) => Talk | null = () => null,
  during: (task: Task) => Talk | null = () => null,
): CompanionView {
  const list = [...tasks];
  const task = newest(list, deviceId, openStatuses);
  if (task === null) {
    return { kind: "ready", last: newest(list, deviceId, endedStatuses), talk: talk(list) };
  }
  if (task.asking !== null && task.asking.stuck !== null) {
    return { kind: "stuck", task, question: task.asking, stuck: task.asking.stuck };
  }
  if (task.asking !== null && task.asking.pause !== null) {
    return { kind: "pause", task, question: task.asking, stage: task.asking.pause };
  }
  if (task.asking !== null) {
    return { kind: "ask", task, question: task.asking };
  }
  const made = moves(task.id);
  const asking = made.findLast((move) => move.status === "asking");
  if (asking !== undefined && task.status === "awaiting_confirmation") {
    return { kind: "confirm", task, move: asking, title: confirmTitle(asking), website: asking.effects.includes("reaches_outside") };
  }
  if (task.status === "awaiting_confirmation") {
    return { kind: "waiting", task };
  }
  return { kind: "working", task, doing: made.at(-1)?.intent ?? null, move: made.at(-1) ?? null, held: heldJobs(list, deviceId).find((job) => !job.direct) ?? null, talk: during(task) };
}
