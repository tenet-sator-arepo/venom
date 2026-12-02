import type { ChecklistStep, GoalQuestion, Task, TaskMove } from "@venom/contracts";

export const doneShowMs = 12_000;

export type CompanionView =
  | { readonly kind: "hidden" }
  | { readonly kind: "working"; readonly task: Task; readonly doing: string | null }
  | { readonly kind: "confirm"; readonly task: Task; readonly move: TaskMove; readonly title: string; readonly website: boolean }
  | { readonly kind: "ask"; readonly task: Task; readonly question: GoalQuestion }
  | { readonly kind: "waiting"; readonly task: Task }
  | { readonly kind: "done"; readonly task: Task; readonly ok: boolean; readonly seconds: number };

const openStatuses: ReadonlySet<Task["status"]> = new Set(["created", "running", "awaiting_confirmation"]);

function newest(tasks: Iterable<Task>, deviceId: string): Task | null {
  let found: Task | null = null;
  for (const task of tasks) {
    if (task.kind === "goal" && task.target_device_id === deviceId && (found === null || task.created_at > found.created_at)) {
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

export function finishedChecklist(steps: readonly ChecklistStep[], ok: boolean): readonly ChecklistStep[] {
  return ok ? steps.map((step) => ({ ...step, state: "done" })) : steps;
}

export function companionView(tasks: Iterable<Task>, moves: (taskId: string) => readonly TaskMove[], deviceId: string, now: number): CompanionView {
  const task = newest(tasks, deviceId);
  if (task === null) {
    return { kind: "hidden" };
  }
  if (!openStatuses.has(task.status)) {
    const ended = Date.parse(task.updated_at);
    if (task.status === "planned" || now - ended > doneShowMs) {
      return { kind: "hidden" };
    }
    return { kind: "done", task, ok: task.status === "completed", seconds: Math.max(1, Math.round((ended - Date.parse(task.created_at)) / 1000)) };
  }
  if (task.asking !== null) {
    return { kind: "ask", task, question: task.asking };
  }
  const list = moves(task.id);
  const asking = list.findLast((move) => move.status === "asking");
  if (asking !== undefined && task.status === "awaiting_confirmation") {
    return { kind: "confirm", task, move: asking, title: confirmTitle(asking), website: asking.effects.includes("reaches_outside") };
  }
  if (task.status === "awaiting_confirmation") {
    return { kind: "waiting", task };
  }
  return { kind: "working", task, doing: list.at(-1)?.intent ?? null };
}
