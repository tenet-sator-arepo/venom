import type { GatewayEvent, Task } from "@venom/contracts";
import type { CompanionPlace } from "../shared/bridge.ts";

export interface CompanionWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  showInactive(): void;
  hide(): void;
  focus(): void;
  setBounds(bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): void;
  setOpacity(opacity: number): void;
  setIgnoreMouseEvents(ignore: boolean, options?: { readonly forward: boolean }): void;
}

export interface MainWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isVisible(): boolean;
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

export type TrayMark = "plain" | "news";

export interface CompanionOptions {
  readonly create: () => CompanionWindow;
  readonly main: () => MainWindow | null;
  readonly deviceId: () => string | null;
  readonly workArea: () => WorkArea;
  readonly mark: (mark: TrayMark, words: string) => void;
  readonly shown?: (ticket: number) => void;
}

const openStatuses: ReadonlySet<Task["status"]> = new Set(["created", "running", "awaiting_confirmation"]);
const margin = 12;
const coveredMs = 1200;

const endedWords: Partial<Record<Task["status"], string>> = {
  completed: "VENOM · Done · click to open",
  failed: "VENOM · Could not finish · click to open",
  stopped: "VENOM · Stopped · click to open",
  cancelled: "VENOM · Stopped · click to open",
};

export class CompanionController {
  readonly #options: CompanionOptions;
  #window: CompanionWindow | null = null;
  #placed: CompanionPlace | null = null;
  #ticket = 0;
  #cover: NodeJS.Timeout | null = null;
  #engaged: string | null = null;
  #tucked = false;
  #blocked = false;
  #forced = false;
  #aside = false;
  #through = false;
  #at: CompanionPlace = "corner";
  #size: { readonly width: number; readonly height: number } | null = null;

  constructor(options: CompanionOptions) {
    this.#options = options;
  }

  get engaged(): string | null {
    return this.#engaged;
  }

  get tucked(): boolean {
    return this.#tucked;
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
      this.#engaged = null;
      if (this.#tucked) {
        this.#options.mark("news", endedWords[task.status] ?? "VENOM · click to open");
      }
    }
  }

  fit(width: unknown, height: unknown, focus: unknown, place: unknown = "corner"): void {
    if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height)) {
      return;
    }
    if (width <= 0 || height <= 0) {
      this.#size = null;
      this.#current()?.hide();
      return;
    }
    this.#at = place === "crown" ? "crown" : "corner";
    const area = this.#options.workArea();
    this.#size = { width: Math.min(Math.ceil(width), area.width), height: Math.min(Math.ceil(height), area.height) };
    if (focus === true && this.#tucked) {
      this.#tucked = false;
      this.#options.mark("plain", "VENOM");
    }
    if (!this.#showing()) {
      this.#current()?.hide();
      return;
    }
    const window = this.#place();
    if (focus === true && this.#engaged !== null) {
      window.focus();
    }
  }

  mainChanged(): void {
    if (this.#showing() && this.#size !== null) {
      this.#place();
    } else if (!this.#showing()) {
      this.#current()?.hide();
    }
  }

  tuck(): void {
    this.#tucked = true;
    this.#current()?.hide();
    this.#options.mark("plain", "VENOM · click to open");
  }

  blocked(on: boolean): void {
    if (this.#blocked === on) {
      return;
    }
    this.#blocked = on;
    this.#forced = false;
    if (on) {
      this.#current()?.hide();
    } else if (this.#showing() && this.#size !== null) {
      this.#place();
    }
  }

  call(): void {
    this.#ensure();
    if (this.#tucked) {
      this.#tucked = false;
      this.#options.mark("plain", "VENOM");
    }
  }

  reveal(): void {
    this.#forced = this.#blocked;
    this.#tucked = false;
    this.#options.mark("plain", "VENOM");
    if (!this.#alone()) {
      this.open();
      return;
    }
    if (this.#size === null) {
      this.open();
    } else {
      this.#place().focus();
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

  stepAside(aside: boolean): void {
    this.#aside = aside;
    this.#letPass();
  }

  through(through: boolean): void {
    if (this.#through !== through) {
      this.#through = through;
      this.#letPass();
    }
  }

  close(): void {
    this.#engaged = null;
  }

  drawn(ticket: unknown): void {
    if (ticket === this.#ticket) {
      this.#uncover();
    }
  }

  #coverUp(window: CompanionWindow): void {
    this.#ticket += 1;
    if (this.#cover !== null) {
      clearTimeout(this.#cover);
    }
    this.#cover = setTimeout(() => this.#uncover(), coveredMs);
    window.setOpacity(0);
  }

  #uncover(): void {
    if (this.#cover !== null) {
      clearTimeout(this.#cover);
      this.#cover = null;
      this.#current()?.setOpacity(1);
    }
  }

  #letPass(): void {
    const window = this.#current();
    if (this.#through && !this.#aside) {
      window?.setIgnoreMouseEvents(true, { forward: true });
    } else {
      window?.setIgnoreMouseEvents(this.#aside);
    }
  }

  #alone(): boolean {
    const main = this.#options.main();
    return main === null || main.isDestroyed() || main.isMinimized() || !main.isVisible();
  }

  #showing(): boolean {
    return !this.#tucked && (this.#alone() || this.#at === "crown") && (!this.#blocked || this.#forced);
  }

  #place(): CompanionWindow {
    const window = this.#ensure();
    const size = this.#size ?? { width: 424, height: 200 };
    const area = this.#options.workArea();
    const spot =
      this.#at === "crown"
        ? { x: area.x + Math.round((area.width - size.width) / 2), y: area.y }
        : { x: area.x + area.width - size.width - margin, y: area.y + area.height - size.height - margin };
    const arriving = this.#options.shown !== undefined && (!window.isVisible() || this.#placed !== this.#at);
    if (arriving) {
      this.#coverUp(window);
    }
    this.#placed = this.#at;
    window.setBounds({ ...spot, ...size });
    if (!window.isVisible()) {
      window.showInactive();
    }
    if (arriving) {
      this.#options.shown?.(this.#ticket);
    }
    return window;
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
    if (this.#engaged === taskId) {
      return;
    }
    this.#engaged = taskId;
    if (this.#tucked) {
      this.#tucked = false;
      this.#options.mark("plain", "VENOM");
    }
    this.#ensure();
    const main = this.#options.main();
    if (main !== null && !main.isDestroyed() && !main.isMinimized()) {
      main.minimize();
    }
    this.mainChanged();
  }
}
