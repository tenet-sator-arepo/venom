import { blockNow, dayFrom, dayKey, dayPlan, endOf, takeOut, withDay, withoutJob, type JobCalendar } from "../shared/job-calendar.ts";
import type { BuildAnswer, PlannedBy } from "../shared/build-view.ts";

export type ClockState = "working" | "done" | "waiting" | "idle" | "gone";
export type NoticeAnswer = "go" | "skip" | "gone";

export interface JobClockOptions {
  readonly calendar: () => Promise<JobCalendar>;
  readonly change: (calendar: JobCalendar) => Promise<void>;
  readonly state: (job: string) => Promise<ClockState>;
  readonly begin: (job: string, by: PlannedBy) => Promise<BuildAnswer>;
  readonly ready: (job: string) => Promise<boolean>;
  readonly tell: (job: string, until: number) => Promise<NoticeAnswer>;
  readonly stop: (job: string) => Promise<void>;
  readonly now?: () => Date;
}

interface Turn {
  readonly key: string;
  readonly job: string;
  readonly until: number | null;
}

export const clockMs = 10_000;

export class JobClock {
  readonly #options: JobClockOptions;
  #timer: ReturnType<typeof setInterval> | null = null;
  #ticking = false;
  #mine: Turn | null = null;
  #begun: string | null = null;
  #place = 0;
  #since: number | null = null;
  #idle = 0;

  constructor(options: JobClockOptions) {
    this.#options = options;
  }

  start(): void {
    this.#timer ??= setInterval(() => void this.tick().catch((error: unknown) => console.error("[venom] the job clock missed a turn", error)), clockMs);
  }

  close(): void {
    if (this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.#ticking) {
      return;
    }
    this.#ticking = true;
    try {
      await this.#turn();
    } finally {
      this.#ticking = false;
    }
  }

  async letGo(job: string): Promise<void> {
    const turn = this.#mine;
    if (turn?.job !== job) {
      return;
    }
    const calendar = await this.#options.calendar();
    await this.#options.change(turn.until === null ? { ...calendar, going: false } : this.#notToday(calendar, job));
  }

  #notToday(calendar: JobCalendar, job: string): JobCalendar {
    const now = this.#now();
    return withDay(calendar, now, takeOut(dayPlan(calendar, now), job));
  }

  #now(): Date {
    return this.#options.now?.() ?? new Date();
  }

  async #agreed(turn: Turn): Promise<boolean> {
    if (turn.until === null || !(await this.#options.ready(turn.job))) {
      return true;
    }
    const answer = await this.#options.tell(turn.job, turn.until);
    const calendar = await this.#options.calendar();
    if (answer === "skip") {
      await this.#options.change(this.#notToday(calendar, turn.job));
    }
    return answer === "go" && blockNow(calendar, this.#now())?.job === turn.job;
  }

  async #turn(): Promise<void> {
    const now = this.#now();
    const calendar = await this.#options.calendar();
    const turn = await this.#wanted(calendar, now);
    if (this.#mine !== null && this.#mine.job !== turn?.job) {
      const { job } = this.#mine;
      if ((await this.#options.state(job)) === "working") {
        await this.#options.stop(job);
        return;
      }
      this.#mine = null;
    }
    if (turn === null || turn.key === this.#begun) {
      return;
    }
    const state = await this.#options.state(turn.job);
    if (state === "working") {
      this.#begun = turn.key;
      return;
    }
    if (!(await this.#agreed(turn))) {
      return;
    }
    const begun = await this.#options.begin(turn.job, turn.until === null ? "queue" : "plan");
    if (begun.ok) {
      this.#begun = turn.key;
      this.#mine = turn;
    }
  }

  async #wanted(calendar: JobCalendar, now: Date): Promise<Turn | null> {
    const block = blockNow(calendar, now);
    if (block !== null) {
      this.#since = null;
      const state = await this.#options.state(block.job);
      if (state === "done" || state === "gone") {
        await this.#options.change(withoutJob(calendar, block.job, dayFrom(now)));
        return null;
      }
      return { key: `${dayKey(now)} ${block.start} ${block.job}`, job: block.job, until: endOf(dayPlan(calendar, now), block) };
    }
    return calendar.going ? this.#queued(calendar, now) : this.#quiet();
  }

  #quiet(): null {
    this.#place = 0;
    this.#since = null;
    this.#idle = 0;
    return null;
  }

  async #queued(calendar: JobCalendar, now: Date): Promise<Turn | null> {
    for (let tries = 0; tries <= calendar.queue.length * 2; tries += 1) {
      const stop = calendar.queue[this.#place];
      if (stop === undefined || this.#idle >= calendar.queue.length) {
        if (stop !== undefined || !calendar.round) {
          this.#quiet();
          await this.#options.change({ ...calendar, going: false });
          return null;
        }
        this.#place = 0;
        continue;
      }
      this.#since ??= now.getTime();
      const key = `queue ${this.#place} ${this.#since} ${stop.job}`;
      const over = now.getTime() - this.#since >= stop.minutes * 60_000;
      const state = await this.#options.state(stop.job);
      const ended = state === "done" || state === "gone" || state === "waiting" || (key === this.#begun && state !== "working");
      if (!over && !ended) {
        return { key, job: stop.job, until: null };
      }
      this.#idle = over ? 0 : this.#idle + 1;
      this.#place += 1;
      this.#since = null;
    }
    return null;
  }
}
