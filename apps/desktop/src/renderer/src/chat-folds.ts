import type { Message, Task, TaskStatus } from "@venom/contracts";

export interface Fold {
  readonly task: Task | null;
  readonly request: string;
  readonly messages: readonly Message[];
  readonly said: readonly Message[];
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

interface Group {
  readonly task: Task | null;
  readonly request: string;
  readonly messages: Message[];
  readonly said: Message[];
  last: Message;
}

function during(tasks: ReadonlyMap<string, Task>, at: string): Task | undefined {
  for (const task of tasks.values()) {
    if (task.kind === "goal" && isSettled(task) && at > task.created_at && at <= task.updated_at) {
      return task;
    }
  }
  return undefined;
}

export function tookWords(task: Task): string {
  const seconds = Math.max(1, Math.round((Date.parse(task.updated_at) - Date.parse(task.created_at)) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function answerWords(task: Task | null): string | null {
  const result = task?.result?.replace(/^Done\.\s*/u, "").trim() ?? "";
  return result.length === 0 ? null : result;
}

export function briefWords(task: Task): string | null {
  if (task.brief !== null) {
    return task.brief;
  }
  const answer = answerWords(task);
  if (answer === null) {
    return null;
  }
  const first = answer.split(/(?<=[.!?])\s/u)[0] ?? answer;
  return first.length <= 90 ? first.replace(/[.!]$/u, "") : `${first.slice(0, 87).trimEnd()}...`;
}

export function jobTitle(task: Task | null, request: string): string {
  return task?.title ?? shortName(request);
}

export function foldTasks(messages: readonly Message[], tasks: ReadonlyMap<string, Task>): Folds {
  const oldest = [...tasks.values()].reduce<string | null>((earliest, task) => (earliest === null || task.created_at < earliest ? task.created_at : earliest), null);
  const groups = new Map<string, Group>();
  const join = (taskId: string, task: Task | null, request: string, message: Message, said: boolean) => {
    const group = groups.get(taskId);
    if (group === undefined) {
      groups.set(taskId, { task, request, messages: said ? [] : [message], said: said ? [message] : [], last: message });
      return;
    }
    (said ? group.said : group.messages).push(message);
    group.last = message;
  };
  let asked = "";
  let replyTo: string | null = null;
  for (const message of messages) {
    if (message.speaker === "user") {
      const job = during(tasks, message.created_at);
      if (job !== undefined) {
        join(job.id, job, job.request_text, message, true);
        replyTo = job.id;
        continue;
      }
      replyTo = null;
      asked = message.text;
      continue;
    }
    if (message.task_id === null) {
      if (replyTo !== null && message.kind === "text" && message.document === null) {
        const task = tasks.get(replyTo) ?? null;
        join(replyTo, task, task?.request_text ?? asked, message, true);
      }
      replyTo = null;
      continue;
    }
    replyTo = null;
    const task = tasks.get(message.task_id);
    const forgotten = task === undefined && oldest !== null && message.created_at < oldest;
    if (!isSettled(task) && !forgotten) {
      continue;
    }
    join(message.task_id, task ?? null, task?.request_text ?? asked, message, false);
  }
  const heads = new Map<string, Fold>();
  const hidden = new Set<string>();
  for (const group of groups.values()) {
    if (group.messages.length === 0) {
      continue;
    }
    heads.set(group.last.id, { task: group.task, request: group.request, messages: group.messages, said: group.said });
    for (const message of [...group.messages, ...group.said]) {
      if (message.id !== group.last.id) {
        hidden.add(message.id);
      }
    }
  }
  return { heads, hidden };
}
