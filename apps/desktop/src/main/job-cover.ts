import type { GatewayEvent } from "@venom/contracts";
import type { BuildAnswer, BuildView, CoverHands, CoverNotice, CoverShown, CoverSize, PlannedBy } from "../shared/build-view.ts";
import type { MainWindow, WorkArea } from "./companion.ts";
import type { NoticeAnswer } from "./job-clock.ts";

export interface CoverWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  show(): void;
  showInactive(): void;
  hide(): void;
  destroy(): void;
  setBounds(bounds: WorkArea): void;
  setContentProtection(on: boolean): void;
  setIgnoreMouseEvents(ignore: boolean, options?: { readonly forward: boolean }): void;
}

export interface JobCoverOptions {
  readonly create: () => CoverWindow;
  readonly main: () => MainWindow | null;
  readonly workArea: () => WorkArea;
  readonly hold: (job: string, on: boolean) => BuildAnswer;
  readonly stop: (job: string) => void;
  readonly changed: (view: CoverShown | null) => void;
  readonly unseenMs?: number;
  readonly noticeMs?: number;
}

const miniSide = 128;
const miniMargin = 20;
const unseenFor = 160;
const noticeFor = 30_000;
const noticeSize = { width: 520, height: 236 } as const;
const movesKept = 3;
const open: ReadonlySet<string> = new Set(["created", "running", "awaiting_confirmation"]);

export class JobCover {
  readonly #options: JobCoverOptions;
  readonly #tasks = new Set<string>();
  #window: CoverWindow | null = null;
  #wanted: { readonly job: string; readonly tone: number } | null = null;
  #build: BuildView | null = null;
  #hands: CoverHands | null = null;
  #planned: { readonly job: string; readonly by: PlannedBy } | null = null;
  #notice: CoverNotice | null = null;
  #answer: ((answer: NoticeAnswer) => void) | null = null;
  #eager: number | null = null;
  #tone = 0;
  #size: CoverSize = "mini";
  #seen = false;
  #work = 0;
  #hidden = 0;
  #off = false;
  #aside = false;
  #touched = false;
  #sealed = false;
  #asks = false;

  constructor(options: JobCoverOptions) {
    this.#options = options;
  }

  get view(): CoverShown | null {
    return this.#notice ?? (this.#build === null ? null : { size: this.#size, tone: this.#tone, build: this.#build, hands: this.#hands, by: this.#by });
  }

  get #by(): PlannedBy | null {
    return this.#planned !== null && this.#planned.job === this.#build?.job ? this.#planned.by : null;
  }

  get working(): boolean {
    return this.#work > 0 && this.#build !== null && !this.#off;
  }

  async tell(name: string, tone: number, build: BuildView | null, until: number): Promise<NoticeAnswer> {
    this.dismiss();
    if (this.#off) {
      return "go";
    }
    const lasts = this.#options.noticeMs ?? noticeFor;
    this.#notice = { size: "notice", tone, name, build, until, ends: Date.now() + lasts, lasts };
    const answered = new Promise<NoticeAnswer>((resolve) => {
      this.#answer = resolve;
    });
    const timer = setTimeout(() => this.#reply("go"), lasts);
    this.#pass();
    this.#place();
    return answered.finally(() => clearTimeout(timer));
  }

  dismiss(): void {
    this.#reply("gone");
  }

  plan(job: string, by: PlannedBy): void {
    this.#planned = { job, by };
    this.#wanted = this.#eager === null ? this.#wanted : { job, tone: this.#eager };
    this.#eager = null;
  }

  #reply(answer: NoticeAnswer): void {
    const reply = this.#answer;
    if (reply === null) {
      return;
    }
    this.#answer = null;
    this.#notice = null;
    this.#hide();
    this.#place();
    reply(answer);
  }

  want(job: string, tone: number): void {
    this.dismiss();
    this.#planned = null;
    this.#wanted = { job, tone };
    this.#off = false;
    if (this.#build?.job === job && this.#build.state === "building") {
      this.#tone = tone;
      this.#fill();
    }
  }

  unwant(job: string): void {
    if (this.#wanted?.job === job) {
      this.#wanted = null;
    }
  }

  follow(build: BuildView, tone = 0): void {
    const mine = this.#build?.job === build.job;
    const wanted = this.#wanted?.job === build.job ? this.#wanted : null;
    if (build.state === "building") {
      const before = this.#build;
      this.#build = build;
      if (wanted !== null) {
        this.#wanted = null;
        this.#tone = wanted.tone;
        this.#fill();
      } else if (!mine) {
        this.#tone = tone;
        this.#size = "mini";
        this.#place();
      } else if (before?.state === "asking" && this.#size === "full") {
        this.#fill();
      } else {
        this.#tell();
      }
      return;
    }
    if (wanted !== null && build.state !== "planning" && build.state !== "asking") {
      this.#wanted = null;
    }
    if (!mine) {
      return;
    }
    this.#build = build;
    if (build.state === "asking") {
      if (this.#size === "full") {
        this.#hide();
        this.#open();
      }
      this.#tell();
      return;
    }
    if (this.#size === "full" || !this.#alone()) {
      this.#end(this.#size === "full");
    } else {
      this.#tell();
    }
  }

  watch(event: GatewayEvent): boolean {
    if (event.type === "task" && event.task.job) {
      this.#tasks.add(event.task.id);
    }
    const task = event.type === "task" ? event.task.id : event.type === "move" ? event.move.task_id : event.type === "message" ? event.message.task_id : null;
    if (task === null || !this.#tasks.has(task) || this.#off) {
      return false;
    }
    if (event.type === "task") {
      this.#hands = open.has(event.task.status) ? { task: event.task, moves: this.#hands?.task.id === task ? this.#hands.moves : [] } : null;
    } else if (event.type === "move" && this.#hands?.task.id === task) {
      const { moves } = this.#hands;
      const known = moves.some(({ id }) => id === event.move.id);
      this.#hands = { ...this.#hands, moves: known ? moves.map((move) => (move.id === event.move.id ? event.move : move)) : [...moves, event.move].slice(-movesKept) };
    }
    this.#consider();
    return true;
  }

  sealed(on: boolean): boolean {
    if (!this.working) {
      return false;
    }
    this.#sealed = on;
    this.#consider();
    return true;
  }

  stepAside(aside: boolean): void {
    this.#aside = aside;
    this.#pass();
  }

  act(act: unknown): void {
    if (this.#notice !== null) {
      if (act === "begin" || act === "skip") {
        this.#eager = act === "begin" ? this.#notice.tone : null;
        this.#reply(act === "begin" ? "go" : "skip");
      }
      return;
    }
    const build = this.#build;
    if (build === null) {
      return;
    }
    if (act === "touch" || act === "leave") {
      this.#touched = act === "touch";
      this.#pass();
    } else if (act === "hold" || act === "resume") {
      this.#options.hold(build.job, act === "hold");
    } else if (act === "aside" || act === "corner") {
      this.#options.hold(build.job, act === "aside");
      this.#size = "mini";
      this.#touched = false;
      this.#pass();
      this.#place();
    } else if (act === "stop") {
      this.#options.stop(build.job);
    } else if (act === "open") {
      if (build.state === "building") {
        this.#fill();
      } else if (build.state === "asking") {
        this.#hide();
        this.#open();
      } else {
        this.#end(true);
      }
    }
  }

  mainChanged(): void {
    if (this.#build === null || this.#notice !== null) {
      return;
    }
    if (this.#alone()) {
      this.#place();
    } else if (this.#seen) {
      if (this.#build.state !== "building" && this.#build.state !== "asking") {
        this.#end(false);
        return;
      }
      if (this.#build.state === "building") {
        this.#size = "mini";
      }
      this.#hide();
      this.#place();
    }
  }

  async behind<T>(work: () => Promise<T>): Promise<T> {
    this.#work += 1;
    this.#touched = false;
    this.#pass();
    this.#clear();
    this.#place();
    try {
      return await work();
    } finally {
      this.#work -= 1;
      if (this.#work === 0) {
        this.#hands = null;
        this.#sealed = false;
        this.#asks = false;
        this.#aside = false;
      }
      this.#pass();
      this.#place();
    }
  }

  async unseen<T>(work: () => Promise<T>): Promise<T> {
    this.#hidden += 1;
    this.#pass();
    if (this.#seen) {
      await new Promise((resolve) => setTimeout(resolve, this.#options.unseenMs ?? unseenFor));
    }
    try {
      return await work();
    } finally {
      this.#hidden -= 1;
      this.#pass();
    }
  }

  forget(job: string): void {
    this.unwant(job);
    if (this.#build?.job === job) {
      this.#end(false);
    }
  }

  broken(): void {
    this.#off = true;
    this.#reply("go");
    this.#size = "mini";
    this.#seen = false;
    this.#current()?.destroy();
    this.#window = null;
    if (this.#build !== null) {
      this.#options.hold(this.#build.job, false);
    }
    this.#build = null;
    this.#open();
  }

  close(): void {
    this.#answer?.("gone");
    this.#answer = null;
    this.#notice = null;
    this.#build = null;
    this.#wanted = null;
    this.#seen = false;
    this.#current()?.destroy();
    this.#window = null;
  }

  #consider(): void {
    const { task, moves } = this.#hands ?? { task: null, moves: [] };
    const asks = this.#sealed || (task?.status === "awaiting_confirmation" && task.asking === null && moves.some(({ status }) => status === "asking"));
    const began = asks && !this.#asks;
    this.#asks = asks;
    this.#pass();
    if (began) {
      this.#fill();
    } else {
      this.#tell();
    }
  }

  #pass(): void {
    const window = this.#current();
    if (window === null) {
      return;
    }
    const busy = this.#work > 0;
    window.setContentProtection(busy || this.#hidden > 0);
    if (busy && !this.#aside && !this.#asks && !this.#touched) {
      window.setIgnoreMouseEvents(true, { forward: true });
    } else {
      window.setIgnoreMouseEvents(busy && this.#aside);
    }
  }

  #clear(): void {
    const main = this.#main();
    if (main !== null && !main.isMinimized()) {
      this.#seen = false;
      main.minimize();
    }
  }

  #fill(): void {
    this.#size = "full";
    this.#clear();
    this.#place(true);
  }

  #end(open: boolean): void {
    this.#build = null;
    this.#hide();
    this.#tell();
    if (open) {
      this.#open();
    }
  }

  #open(): void {
    const main = this.#main();
    if (main === null) {
      return;
    }
    if (main.isMinimized()) {
      main.restore();
    }
    main.show();
    main.focus();
  }

  #place(chosen = false): void {
    this.#tell();
    if (this.#off || !this.#may()) {
      return;
    }
    const window = this.#ensure();
    const area = this.#options.workArea();
    const { width, height } = this.#notice !== null ? noticeSize : { width: miniSide, height: miniSide };
    window.setBounds(this.#notice === null && this.#size === "full" ? { ...area } : { x: area.x + area.width - width - miniMargin, y: area.y + area.height - height - miniMargin, width, height });
    if (!window.isVisible() || chosen) {
      if (chosen) {
        window.show();
      } else {
        window.showInactive();
      }
    }
    this.#seen = true;
  }

  #may(): boolean {
    if (this.#notice !== null) {
      return true;
    }
    if (this.#build === null) {
      return false;
    }
    const planned = this.#size === "mini" && this.#by !== null && this.#build.state === "building";
    return (this.#alone() || planned) && (this.#size === "mini" || this.#build.state === "building");
  }

  #hide(): void {
    this.#seen = false;
    this.#current()?.hide();
  }

  #tell(): void {
    this.#options.changed(this.view);
  }

  #main(): MainWindow | null {
    const main = this.#options.main();
    return main === null || main.isDestroyed() ? null : main;
  }

  #alone(): boolean {
    const main = this.#main();
    return main === null || main.isMinimized() || !main.isVisible();
  }

  #current(): CoverWindow | null {
    return this.#window !== null && !this.#window.isDestroyed() ? this.#window : null;
  }

  #ensure(): CoverWindow {
    const current = this.#current();
    if (current !== null) {
      return current;
    }
    this.#window = this.#options.create();
    this.#pass();
    return this.#window;
  }
}
