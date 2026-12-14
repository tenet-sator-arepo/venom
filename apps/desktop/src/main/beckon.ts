import type { GatewayEvent } from "@venom/contracts";

export interface BeckonWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
  isFocused(): boolean;
  minimize(): void;
  restore(): void;
  show(): void;
  focus(): void;
  moveTop(): void;
  setAlwaysOnTop(flag: boolean, level?: "screen-saver"): void;
  flashFrame(flag: boolean): void;
}

export interface BeckonOptions {
  readonly window: () => BeckonWindow | null;
  readonly deviceId: () => string | null;
}

export class Beckon {
  readonly #options: BeckonOptions;
  readonly #mine = new Set<string>();
  readonly #waiting = new Map<string, string>();
  #sealed = false;
  #held = false;
  #raised = false;

  constructor(options: BeckonOptions) {
    this.#options = options;
  }

  get held(): boolean {
    return this.#held;
  }

  follow(event: GatewayEvent): void {
    if (event.type === "task") {
      const { task } = event;
      if (task.kind !== "goal" || task.target_device_id === null || task.target_device_id !== this.#options.deviceId()) {
        return;
      }
      this.#mine.add(task.id);
      this.#wait(task.id, "question", task.asking === null ? null : `ask:${task.asking.question}`);
      return;
    }
    if (event.type === "move" && this.#mine.has(event.move.task_id)) {
      this.#wait(event.move.task_id, "move", event.move.status === "asking" ? `move:${event.move.id}` : null);
    }
  }

  sealed(open: boolean): void {
    this.#sealed = open;
    if (open) {
      this.#call();
    } else {
      this.#settle();
    }
  }

  #wait(task: string, kind: string, key: string | null): void {
    const slot = `${task}:${kind}`;
    if (key === null) {
      if (this.#waiting.delete(slot)) {
        this.#settle();
      }
      return;
    }
    if (this.#waiting.get(slot) === key) {
      return;
    }
    this.#waiting.set(slot, key);
    this.#call();
  }

  #call(): void {
    const window = this.#options.window();
    if (window === null || window.isDestroyed()) {
      return;
    }
    if (window.isMinimized() || !window.isVisible()) {
      return;
    }
    if (!this.#held) {
      this.#raised = !window.isFocused();
    }
    window.show();
    window.setAlwaysOnTop(true, "screen-saver");
    window.moveTop();
    window.focus();
    window.flashFrame(true);
    this.#held = true;
  }

  #settle(): void {
    if (!this.#held || this.#sealed || this.#waiting.size > 0) {
      return;
    }
    this.#held = false;
    const window = this.#options.window();
    if (window === null || window.isDestroyed()) {
      return;
    }
    window.setAlwaysOnTop(false);
    window.flashFrame(false);
    if (this.#raised) {
      this.#raised = false;
      window.minimize();
    }
  }
}
