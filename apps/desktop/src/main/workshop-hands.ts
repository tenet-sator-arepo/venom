import type { StartJob, Task } from "@venom/contracts";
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
  readonly everyMs?: number;
}

export type UseHands = (goal: string, title: string, signal: AbortSignal) => Promise<HandsDone>;

const ended: ReadonlySet<Task["status"]> = new Set(["completed", "failed", "cancelled", "stopped"]);
const stoppedWords = "VENOM's hands were stopped before they finished.";
const checkMs = 20_000;

function told(task: Task): HandsDone {
  const words = task.result ?? task.brief ?? "";
  return task.status === "completed" ? { worked: true, words: words || "VENOM's hands finished." } : { worked: false, words: `VENOM's hands did not finish: ${words || "no reason was given"}` };
}

export function handsOf({ start, stop, tasks, follow, everyMs = checkMs }: HandsOptions): UseHands {
  return async (goal, title, signal) => {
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
      if (task.id === mine && ended.has(task.status)) {
        settle(told(task));
      }
    };
    const leave = follow(notice);
    const halt = (): void => settle({ worked: false, words: stoppedWords });
    signal.addEventListener("abort", halt, { once: true });
    const check = setInterval(() => void tasks().then((all) => all.forEach(notice), () => undefined), everyMs);
    try {
      const started = await start({ goal, title: title.slice(0, 60), brief: { plan: [], deliverable: null, notes: [], sources: [] }, resumes: null });
      if (!started.ok) {
        return { worked: false, words: `VENOM's hands could not start: ${started.reason}` };
      }
      mine = started.task.id;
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
    }
  };
}
