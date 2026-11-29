import type { Message, Task, TaskStatus } from "@venom/contracts";

export interface Fold {
  readonly task: Task | null;
  readonly request: string;
  readonly messages: readonly Message[];
}

export interface Folds {
  readonly heads: ReadonlyMap<string, Fold>;
  readonly hidden: ReadonlySet<string>;
}

const settled: ReadonlySet<TaskStatus> = new Set(["completed", "failed", "cancelled", "stopped"]);

const places: readonly (readonly [RegExp, string])[] = [
  [/\bbing\b/iu, "Bing"],
  [/\bgoogle\b/iu, "Google"],
  [/\byoutube\b/iu, "YouTube"],
  [/\bgmail\b/iu, "Gmail"],
  [/\bwhatsapp\b/iu, "WhatsApp"],
  [/\bspotify\b/iu, "Spotify"],
  [/\bcalculator\b/iu, "Calculator"],
  [/\bnotepad\b/iu, "Notepad"],
  [/\bexcel\b/iu, "Excel"],
  [/\bpowerpoint\b/iu, "PowerPoint"],
  [/\boutlook\b/iu, "Outlook"],
  [/\bteams\b/iu, "Teams"],
  [/\b(?:microsoft word|ms word|open word|in word|word document)\b/iu, "Word"],
  [/\b(?:vs ?code|visual studio code)\b/iu, "VS Code"],
  [/\b(?:file explorer|explorer|folder)\b/iu, "Files"],
  [/\bdesktop\b/iu, "Desktop"],
  [/\bpaint\b/iu, "Paint"],
  [/\bsettings\b/iu, "Settings"],
  [/\b(?:terminal|powershell)\b/iu, "Terminal"],
  [/\bcalendar\b/iu, "Calendar"],
  [/\bchrome\b/iu, "Chrome"],
  [/\bedge\b/iu, "Edge"],
  [/\b(?:browser|tab|website|web)\b/iu, "Web"],
];

const deeds: readonly (readonly [RegExp, string])[] = [
  [/\b(?:search|look up|google it|find)\b/iu, "search"],
  [/\b(?:e-?mail|mail)\b/iu, "email"],
  [/\b(?:delete|remove|clean)\b/iu, "cleanup"],
  [/\b(?:download)\b/iu, "download"],
  [/\b(?:play|watch|listen)\b/iu, "player"],
  [/\b(?:type|write|note)\b/iu, "typing"],
];

const quiet = new Set(["a", "an", "the", "and", "or", "to", "for", "of", "in", "on", "at", "my", "me", "i", "you", "can", "could", "please", "would", "will", "open", "use", "instead", "it", "this", "that", "with", "then", "now", "just", "go", "another", "new", "some", "about", "from", "is", "be"]);

function capital(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function firstMatch(text: string, table: readonly (readonly [RegExp, string])[]): string | null {
  return table.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

function wordsOf(text: string): readonly string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/u)
    .filter((word) => word.length > 1 && !quiet.has(word));
}

export function shortName(request: string): string {
  const place = firstMatch(request, places);
  const deed = firstMatch(request, deeds);
  if (place !== null && place !== "Web") {
    return `${place} ${deed ?? "task"}`;
  }
  if (deed === "search") {
    const after = /\b(?:search|look up|find)\b(?:\s+for)?\s+(.+)$/iu.exec(request)?.[1] ?? "";
    const subject = wordsOf(after)[0];
    return subject === undefined ? "Web search" : `${capital(subject)} search`;
  }
  if (place === "Web") {
    return `Web ${deed ?? "task"}`;
  }
  const first = wordsOf(request)[0];
  return first === undefined ? "Task" : `${capital(first)} ${deed ?? "task"}`;
}

export function isSettled(task: Task | undefined): task is Task {
  return task !== undefined && settled.has(task.status);
}

export function foldTitle(request: string): string {
  const words = request.replace(/^[\s"'“”]+|[\s"'“”]+$/gu, "").replace(/\s+/gu, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function foldTasks(messages: readonly Message[], tasks: ReadonlyMap<string, Task>): Folds {
  const oldest = [...tasks.values()].reduce<string | null>((earliest, task) => (earliest === null || task.created_at < earliest ? task.created_at : earliest), null);
  const groups = new Map<string, { task: Task | null; request: string; messages: Message[] }>();
  let asked = "";
  for (const message of messages) {
    if (message.speaker === "user") {
      asked = message.text;
      continue;
    }
    if (message.task_id === null) {
      continue;
    }
    const task = tasks.get(message.task_id);
    const forgotten = task === undefined && oldest !== null && message.created_at < oldest;
    if (!isSettled(task) && !forgotten) {
      continue;
    }
    const group = groups.get(message.task_id);
    if (group === undefined) {
      groups.set(message.task_id, { task: task ?? null, request: task?.request_text ?? asked, messages: [message] });
    } else {
      group.messages.push(message);
    }
  }
  const heads = new Map<string, Fold>();
  const hidden = new Set<string>();
  for (const group of groups.values()) {
    const [head, ...rest] = group.messages;
    if (head === undefined) {
      continue;
    }
    heads.set(head.id, group);
    for (const message of rest) {
      hidden.add(message.id);
    }
  }
  return { heads, hidden };
}
