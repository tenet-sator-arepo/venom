import type { GatewayEvent, Task } from "@venom/contracts";

const endedStatuses: ReadonlySet<Task["status"]> = new Set(["completed", "failed", "stopped", "cancelled"]);

export interface AttentionOptions {
  readonly idleSeconds: () => number;
  readonly ownFocused: () => boolean;
  readonly interrupted: (taskId: string) => void;
  readonly now?: () => number;
  readonly everyMs?: number;
  readonly graceMs?: number;
  readonly activeMs?: number;
  readonly handoffMs?: number;
  readonly againMs?: number;
}

export class Attention {
  readonly #idleSeconds: () => number;
  readonly #ownFocused: () => boolean;
  readonly #interrupted: (taskId: string) => void;
  readonly #now: () => number;
  readonly #everyMs: number;
  readonly #graceMs: number;
  readonly #activeMs: number;
  readonly #handoffMs: number;
  readonly #againMs: number;
  #ownAt = Number.NEGATIVE_INFINITY;
  #task: string | null = null;
  #lastCommand = 0;
  #quietUntil = 0;
  #moving = 0;
  #told = false;
  #toldAt = Number.NEGATIVE_INFINITY;
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor({ idleSeconds, ownFocused, interrupted, now = Date.now, everyMs = 400, graceMs = 1500, activeMs = 90_000, handoffMs = 5000, againMs = 4000 }: AttentionOptions) {
    this.#idleSeconds = idleSeconds;
    this.#ownFocused = ownFocused;
    this.#interrupted = interrupted;
    this.#now = now;
    this.#everyMs = everyMs;
    this.#graceMs = graceMs;
    this.#activeMs = activeMs;
    this.#handoffMs = handoffMs;
    this.#againMs = againMs;
  }

  started(taskId: string, moving: boolean): void {
    const now = this.#now();
    if (taskId !== this.#task || this.#told) {
      this.#task = taskId;
      this.#told = false;
      this.#quietUntil = now + this.#graceMs;
    }
    this.#lastCommand = now;
    if (this.#ownFocused()) {
      this.#ownAt = now;
    }
    if (moving) {
      this.#moving += 1;
    }
    this.#timer ??= setInterval(() => this.#check(), this.#everyMs);
  }

  finished(taskId: string, moving: boolean): void {
    if (taskId !== this.#task) {
      return;
    }
    const now = this.#now();
    this.#lastCommand = now;
    if (moving) {
      this.#moving = Math.max(0, this.#moving - 1);
      this.#quietUntil = now + this.#graceMs;
    }
  }

  follow(event: GatewayEvent): void {
    if (event.type === "task" && event.task.id === this.#task && endedStatuses.has(event.task.status)) {
      this.stop();
    }
  }

  stop(): void {
    if (this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
    this.#task = null;
    this.#moving = 0;
  }

  #check(): void {
    const now = this.#now();
    const task = this.#task;
    if (task === null || now - Math.max(this.#lastCommand, this.#toldAt) > this.#activeMs) {
      this.stop();
      return;
    }
    if (this.#ownFocused()) {
      this.#ownAt = now;
      return;
    }
    if ((this.#told && now - this.#toldAt < this.#againMs) || this.#moving > 0 || now < this.#quietUntil || now - this.#ownAt < this.#handoffMs) {
      return;
    }
    if (this.#idleSeconds() === 0) {
      this.#told = true;
      this.#toldAt = now;
      this.#interrupted(task);
    }
  }
}
