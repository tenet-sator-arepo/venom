import { heardReplies, type JobBrief, type MessageEvent, type StartJob, type Task } from "@venom/contracts";
import type { TaskResult } from "../shared/bridge.ts";

export interface HandsDone {
  readonly worked: boolean;
  readonly words: string;
}

export interface HandsOptions {
  readonly start: (job: StartJob) => Promise<TaskResult>;
  readonly stop: (task: string) => Promise<unknown>;
  readonly tasks: () => Promise<readonly Task[]>;
  readonly follow: (listener: (task: Task) => void) => () => void;
  readonly hear: (listener: (event: MessageEvent) => void) => () => void;
  readonly everyMs?: number;
}

export interface HandsErrand {
  readonly goal: string;
  readonly title: string;
  readonly brief: JobBrief;
  readonly began: (task: string) => void;
  readonly heard: (words: string) => void;
  readonly went: (share: number) => void;
}

export type UseHands = (errand: HandsErrand, signal: AbortSignal) => Promise<HandsDone>;

const ended: ReadonlySet<Task["status"]> = new Set(["completed", "failed", "cancelled", "stopped"]);
const stoppedWords = "VENOM's hands were stopped before they finished.";
const checkMs = 20_000;
const taken: ReadonlySet<string> = new Set(Object.values(heardReplies));

function told(task: Task): HandsDone {
  const words = task.result ?? task.brief ?? "";
  return task.status === "completed" ? { worked: true, words: words || "VENOM's hands finished." } : { worked: false, words: `VENOM's hands did not finish: ${words || "no reason was given"}` };
}

export function handsOf({ start, stop, tasks, follow, hear, everyMs = checkMs }: HandsOptions): UseHands {
  return async ({ goal, title, brief, began, heard, went }, signal) => {
    if (signal.aborted) {
      return { worked: false, words: stoppedWords };
    }
    const seen = new Map<string, Task>();
    let mine: string | null = null;
    let settle: (done: HandsDone) => void = () => undefined;
    const finished = new Promise<HandsDone>((resolve) => {
      settle = resolve;
    });
    const notice = (task: Task): void => {
      seen.set(task.id, task);
      if (task.id === mine && task.checklist.length > 0) {
        went(task.checklist.filter(({ state }) => state === "done").length / task.checklist.length);
      }
      if (task.id === mine && ended.has(task.status)) {
        settle(told(task));
      }
    };
    const leave = follow(notice);
    const said = new Map<string, string>();
    const deaf = hear(({ request_id, message }) => {
      if (mine === null) {
        return;
      }
      if (message.speaker === "user") {
        const asking = seen.get(mine)?.asking ?? null;
        said.set(request_id, asking === null || asking.pause !== null || asking.stuck !== null ? message.text : `VENOM asked: "${asking.question}" She answered: ${message.text}`);
        return;
      }
      const words = said.get(request_id);
      if (words !== undefined && taken.has(message.text)) {
        said.delete(request_id);
        heard(words);
      }
    });
    const halt = (): void => settle({ worked: false, words: stoppedWords });
    signal.addEventListener("abort", halt, { once: true });
    const check = setInterval(() => void tasks().then((all) => all.forEach(notice), () => undefined), everyMs);
    try {
      const started = await start({ goal, title: title.slice(0, 60), brief, resumes: null, part: true });
      if (!started.ok) {
        return { worked: false, words: `VENOM's hands could not start: ${started.reason}` };
      }
      mine = started.task.id;
      began(mine);
      notice(seen.get(mine) ?? started.task);
      const done = await finished;
      if (signal.aborted) {
        await stop(mine).catch(() => undefined);
      }
      return done;
    } finally {
      clearInterval(check);
      signal.removeEventListener("abort", halt);
      leave();
      deaf();
    }
  };
}
