import type { Blocker, BlockerKind, GatewayEvent, Task } from "@venom/contracts";
import type { BlockerHeld, BlockerState, BlockerView } from "../shared/bridge.ts";

export interface BlockerWindow {
  isDestroyed(): boolean;
  show(): void;
  hide(): void;
}

export type FixResult = "handed" | "failed";

export type Checked = Blocker | null | "failed";

export interface BlockerOptions {
  readonly create: () => BlockerWindow;
  readonly deviceId: () => string | null;
  readonly fix: (kind: BlockerKind) => Promise<FixResult>;
  readonly reload: (taskId: string) => Promise<Checked>;
  readonly resume: (taskId: string) => Promise<boolean>;
}

const endedStatuses: ReadonlySet<Task["status"]> = new Set(["completed", "failed", "stopped", "cancelled"]);

export class BlockerController {
  readonly #options: BlockerOptions;
  readonly #listeners = new Set<(state: BlockerState) => void>();
  readonly #elsewhere = new Set<string>();
  readonly #ended = new Set<string>();
  #window: BlockerWindow | null = null;
  #view: BlockerView | null = null;
  #held: BlockerHeld | null = null;
  #task: string | null = null;
  #job: string | null = null;
  #dismissed: BlockerKind | null = null;

  constructor(options: BlockerOptions) {
    this.#options = options;
  }

  get state(): BlockerState {
    return { shown: this.#view, held: this.#held };
  }

  onChange(listener: (state: BlockerState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  hold(job: string, { kind, balance }: Pick<Blocker, "kind" | "balance">): void {
    this.#job = job;
    this.#task = job;
    this.#held = { kind, balance };
    this.#dismissed = null;
    this.#open({ kind, stage: "ask", balance });
  }

  follow(event: GatewayEvent): void {
    if (event.type === "task") {
      const { task } = event;
      if (task.target_device_id !== null && task.target_device_id !== this.#options.deviceId()) {
        this.#elsewhere.add(task.id);
      }
      if (endedStatuses.has(task.status)) {
        this.#ended.add(task.id);
      }
      return;
    }
    if (event.type !== "blocker") {
      return;
    }
    const { blocker } = event;
    if (blocker === null) {
      this.#release();
      return;
    }
    if (blocker.task_id !== null && this.#elsewhere.has(blocker.task_id)) {
      return;
    }
    this.#task = blocker.task_id;
    this.#job = null;
    this.#held = blocker.task_id !== null && this.#ended.has(blocker.task_id) ? null : { kind: blocker.kind, balance: blocker.balance };
    if (blocker.kind === this.#dismissed) {
      this.#emit();
      return;
    }
    this.#open({ kind: blocker.kind, stage: "ask", balance: blocker.balance });
  }

  async act(action: unknown): Promise<void> {
    if (action === "show") {
      if (this.#held !== null && this.#view === null) {
        this.#dismissed = null;
        this.#open({ ...this.#held, stage: "ask" });
      }
      return;
    }
    const view = this.#view;
    if (view === null) {
      return;
    }
    switch (action) {
      case "close":
      case "tuck":
        this.#dismissed = view.kind;
        this.#hide();
        return;
      case "fix":
        return this.#fix(view);
      case "reload":
        return this.#reload(view);
      case "resume":
        return this.#resume(view);
    }
  }

  close(): void {
    this.#view = null;
    this.#current()?.hide();
  }

  async #fix(view: BlockerView): Promise<void> {
    if (view.stage !== "ask" && view.stage !== "still") {
      return;
    }
    this.#set({ ...view, stage: "fixing" });
    const result = await this.#options.fix(view.kind).catch((): FixResult => "failed");
    if (this.#still(view, "fixing")) {
      this.#set({ ...view, stage: result === "handed" ? "handed" : view.stage });
    }
  }

  async #reload(view: BlockerView): Promise<void> {
    const task = this.#task;
    if (task === null || (view.stage !== "ask" && view.stage !== "handed" && view.stage !== "still")) {
      return;
    }
    this.#set({ ...view, stage: "checking" });
    const found = await this.#options.reload(task).catch((): Checked => "failed");
    if (!this.#still(view, "checking")) {
      return;
    }
    if (found === null) {
      this.#set({ ...view, stage: "clear" });
    } else if (found === "failed" || found.kind === view.kind) {
      this.#set({ ...view, stage: "still", balance: found === "failed" ? view.balance : found.balance });
    } else {
      this.#held = { kind: found.kind, balance: found.balance };
      this.#set({ kind: found.kind, stage: "ask", balance: found.balance });
    }
  }

  async #resume(view: BlockerView): Promise<void> {
    const task = this.#task;
    if (task === null || view.stage !== "clear") {
      return;
    }
    const resumed = await this.#options.resume(task).catch(() => false);
    if (!resumed || this.#job === task) {
      this.#release();
      return;
    }
    this.#dismissed = null;
    this.#hide();
  }

  #still(view: BlockerView, stage: BlockerView["stage"]): boolean {
    return this.#view?.kind === view.kind && this.#view.stage === stage;
  }

  #release(): void {
    this.#held = null;
    this.#task = null;
    this.#job = null;
    this.#dismissed = null;
    if (this.#view !== null) {
      this.#hide();
    } else {
      this.#emit();
    }
  }

  #open(view: BlockerView): void {
    this.#set(view);
    this.#ensure().show();
  }

  #hide(): void {
    this.#set(null);
    this.#current()?.hide();
  }

  #set(view: BlockerView | null): void {
    this.#view = view;
    this.#emit();
  }

  #emit(): void {
    const state = this.state;
    for (const listener of this.#listeners) {
      listener(state);
    }
  }

  #current(): BlockerWindow | null {
    return this.#window !== null && !this.#window.isDestroyed() ? this.#window : null;
  }

  #ensure(): BlockerWindow {
    const current = this.#current();
    if (current !== null) {
      return current;
    }
    this.#window = this.#options.create();
    return this.#window;
  }
}
