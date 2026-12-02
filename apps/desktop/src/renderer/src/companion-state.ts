import type { GoalQuestion, Message, Task, TaskMove } from "@venom/contracts";

export type CompanionView =
  | { readonly kind: "hidden" }
  | { readonly kind: "ready"; readonly last: Task | null }
  | { readonly kind: "working"; readonly task: Task; readonly doing: string | null }
  | { readonly kind: "confirm"; readonly task: Task; readonly move: TaskMove; readonly title: string; readonly website: boolean }
  | { readonly kind: "ask"; readonly task: Task; readonly question: GoalQuestion }
  | { readonly kind: "waiting"; readonly task: Task };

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

export function companionView(tasks: Iterable<Task>, moves: (taskId: string) => readonly TaskMove[], deviceId: string): CompanionView {
  const list = [...tasks];
  const task = newest(list, deviceId, openStatuses);
  if (task === null) {
    return { kind: "ready", last: newest(list, deviceId, endedStatuses) };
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
  return { kind: "working", task, doing: made.at(-1)?.intent ?? null };
}
