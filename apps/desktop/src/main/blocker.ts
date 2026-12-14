import type { BlockerKind, GatewayEvent, Task } from "@venom/contracts";
import type { BlockerHeld, BlockerStage, BlockerState, BlockerView } from "../shared/bridge.ts";

export interface BlockerWindow {
  isDestroyed(): boolean;
  show(): void;
  hide(): void;
}

export type FixResult = "handed" | "waiting" | "failed";

export interface BlockerOptions {
  readonly create: () => BlockerWindow;
  readonly deviceId: () => string | null;
  readonly fix: (kind: BlockerKind) => Promise<FixResult>;
  readonly settleMs?: number;
}

const settleMs = 1800;
const endedStatuses: ReadonlySet<Task["status"]> = new Set(["completed", "failed", "stopped", "cancelled"]);

export class BlockerController {
  readonly #options: BlockerOptions;
  readonly #listeners = new Set<(state: BlockerState) => void>();
  readonly #elsewhere = new Set<string>();
  readonly #ended = new Set<string>();
  #window: BlockerWindow | null = null;
  #view: BlockerView | null = null;
  #held: BlockerHeld | null = null;
  #dismissed: BlockerKind | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;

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
      this.#held = null;
      this.#dismissed = null;
      if (this.#view !== null && this.#view.stage !== "handed") {
        this.#settle("clear");
      } else {
        this.#emit();
      }
      return;
    }
    if (blocker.task_id !== null && this.#elsewhere.has(blocker.task_id)) {
      return;
    }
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
    if (action === "close" || action === "tuck") {
      this.#dismissed = view.kind;
      this.#hide();
      return;
    }
    if (action !== "fix" || view.stage !== "ask") {
      return;
    }
    this.#set({ ...view, stage: "fixing" });
    const result = await this.#options.fix(view.kind).catch((): FixResult => "failed");
    if (this.#view?.kind !== view.kind || this.#view.stage !== "fixing") {
      return;
    }
    if (result === "handed") {
      this.#dismissed = view.kind;
      this.#settle("handed");
    } else if (result === "failed") {
      this.#set({ ...view, stage: "ask" });
    }
  }

  close(): void {
    this.#stopTimer();
    this.#view = null;
    this.#current()?.hide();
  }

  #open(view: BlockerView): void {
    this.#stopTimer();
    this.#set(view);
    this.#ensure().show();
  }

  #settle(stage: BlockerStage): void {
    if (this.#view === null) {
      return;
    }
    this.#set({ ...this.#view, stage });
    this.#stopTimer();
    this.#timer = setTimeout(() => this.#hide(), this.#options.settleMs ?? settleMs);
  }

  #hide(): void {
    this.#stopTimer();
    this.#set(null);
    this.#current()?.hide();
  }

  #stopTimer(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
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
