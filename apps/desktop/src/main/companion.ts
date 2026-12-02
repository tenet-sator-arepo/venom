import type { GatewayEvent, Task } from "@venom/contracts";

export interface CompanionWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  showInactive(): void;
  hide(): void;
  focus(): void;
  setBounds(bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): void;
}

export interface MainWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  minimize(): void;
  restore(): void;
  show(): void;
  focus(): void;
}

export interface WorkArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CompanionOptions {
  readonly create: () => CompanionWindow;
  readonly main: () => MainWindow | null;
  readonly deviceId: () => string | null;
  readonly workArea: () => WorkArea;
  readonly restoreDelayMs?: number;
}

const openStatuses: ReadonlySet<Task["status"]> = new Set(["created", "running", "awaiting_confirmation"]);
const margin = 12;

export class CompanionController {
  readonly #options: CompanionOptions;
  #window: CompanionWindow | null = null;
  #engaged: string | null = null;
  #restore: ReturnType<typeof setTimeout> | null = null;

  constructor(options: CompanionOptions) {
    this.#options = options;
  }

  get engaged(): string | null {
    return this.#engaged;
  }

  follow(event: GatewayEvent): void {
    if (event.type !== "task") {
      return;
    }
    const { task } = event;
    if (task.kind !== "goal" || task.target_device_id === null || task.target_device_id !== this.#options.deviceId()) {
      return;
    }
    if (openStatuses.has(task.status)) {
      this.#engage(task.id);
    } else if (this.#engaged === task.id) {
      this.#release();
    }
  }

  fit(width: unknown, height: unknown, focus: unknown): void {
    if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height)) {
      return;
    }
    if (width <= 0 || height <= 0) {
      this.#current()?.hide();
      return;
    }
    const window = this.#window ?? this.#ensure();
    const area = this.#options.workArea();
    const fitted = { width: Math.min(Math.ceil(width), area.width), height: Math.min(Math.ceil(height), area.height) };
    window.setBounds({ x: area.x + area.width - fitted.width - margin, y: area.y + area.height - fitted.height - margin, ...fitted });
    if (!window.isVisible()) {
      window.showInactive();
    }
    if (focus === true && this.#engaged !== null) {
      window.focus();
    }
  }

  open(): void {
    const main = this.#options.main();
    if (main === null || main.isDestroyed()) {
      return;
    }
    if (main.isMinimized()) {
      main.restore();
    }
    main.show();
    main.focus();
  }

  start(): void {
    this.#ensure();
  }

  close(): void {
    if (this.#restore !== null) {
      clearTimeout(this.#restore);
      this.#restore = null;
    }
    this.#engaged = null;
  }

  #current(): CompanionWindow | null {
    return this.#window !== null && !this.#window.isDestroyed() ? this.#window : null;
  }

  #ensure(): CompanionWindow {
    const current = this.#current();
    if (current !== null) {
      return current;
    }
    this.#window = this.#options.create();
    return this.#window;
  }

  #engage(taskId: string): void {
    if (this.#restore !== null) {
      clearTimeout(this.#restore);
      this.#restore = null;
    }
    if (this.#engaged === taskId) {
      return;
    }
    this.#engaged = taskId;
    this.#ensure();
    const main = this.#options.main();
    if (main !== null && !main.isDestroyed() && !main.isMinimized()) {
      main.minimize();
    }
  }

  #release(): void {
    this.#engaged = null;
    this.#restore = setTimeout(() => {
      this.#restore = null;
      const main = this.#options.main();
      if (this.#engaged === null && main !== null && !main.isDestroyed() && main.isMinimized()) {
        main.restore();
      }
    }, this.#options.restoreDelayMs ?? 1500);
  }
}
