import type { GatewayEvent, Task, TaskMove } from "@venom/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { JobCover, type CoverWindow } from "../src/main/job-cover.ts";
import type { MainWindow, WorkArea } from "../src/main/companion.ts";
import type { BuildState, BuildView, CoverView } from "../src/shared/build-view.ts";

const area: WorkArea = { x: 0, y: 0, width: 1536, height: 816 };
const build = (state: BuildState, job = "shop"): BuildView => ({ job, name: "Shop", state, percent: 6, line: "", folder: "", facts: 0, unproved: 0, parts: [], need: null, remarks: [], trouble: null, ideas: [], live: null, ask: null, stand: null, held: "no", stage: null });

let bounds: WorkArea | null = null;
let shown = false;
let hiddenFromPictures = false;
let passes = false;
let made = 0;
let small = false;
let holds: (readonly [string, boolean])[] = [];
let stops: string[] = [];
let told: (CoverView | null)[] = [];
let cover: JobCover;

const popup: CoverWindow = {
  isDestroyed: () => false,
  isVisible: () => shown,
  show: () => void (shown = true),
  showInactive: () => void (shown = true),
  hide: () => void (shown = false),
  destroy: () => void (shown = false),
  setBounds: (next) => void (bounds = next),
  setContentProtection: (on) => void (hiddenFromPictures = on),
  setIgnoreMouseEvents: (on) => void (passes = on),
};
const main: MainWindow = {
  isDestroyed: () => false,
  isMinimized: () => small,
  isVisible: () => true,
  minimize: () => {
    small = true;
    cover.mainChanged();
  },
  restore: () => {
    small = false;
    cover.mainChanged();
  },
  show: () => undefined,
  focus: () => undefined,
};

beforeEach(() => {
  [bounds, shown, hiddenFromPictures, passes, made, small, holds, stops, told] = [null, false, false, false, 0, false, [], [], []];
  cover = new JobCover({ create: () => ((made += 1), popup), main: () => main, workArea: () => area, hold: (job, on) => (holds.push([job, on]), { ok: true }), stop: (job) => void stops.push(job), changed: (view) => void told.push(view), unseenMs: 1 });
});

const taskEvent = (id: string, job: boolean, status: Task["status"] = "running") => ({ type: "task", task: { id, job, status, asking: null } }) as GatewayEvent;
const moveEvent = (task: string, status: TaskMove["status"]) => ({ type: "move", move: { id: "move", task_id: task, status } }) as GatewayEvent;

const begin = (): void => {
  cover.want("shop", 2);
  cover.follow(build("building"));
};

describe("the job popup", () => {
  it("covers the screen when she presses Start, and VENOM's own window goes away", () => {
    cover.want("shop", 2);
    cover.follow(build("planning"));
    expect([shown, small]).toEqual([false, false]);
    cover.follow(build("building"));
    expect([shown, small]).toEqual([true, true]);
    expect(bounds).toEqual(area);
    expect(told.at(-1)).toMatchObject({ size: "full", tone: 2, build: { job: "shop" } });
  });

  it("never covers the screen for a plan, or for work that began by itself", () => {
    cover.want("shop", 2);
    cover.follow(build("planning"));
    cover.follow(build("ready"));
    cover.follow(build("building"));
    expect([shown, small]).toEqual([false, false]);
    small = true;
    cover.mainChanged();
    expect(bounds).toMatchObject({ width: 128, height: 128 });
  });

  it("steps aside paused, goes on in the corner, comes back and stops", () => {
    begin();
    cover.act("hold");
    cover.act("aside");
    expect(holds).toEqual([["shop", true], ["shop", true]]);
    expect(bounds).toMatchObject({ width: 128 });
    cover.act("open");
    expect(bounds).toEqual(area);
    cover.act("resume");
    cover.act("corner");
    expect(holds.slice(2)).toEqual([["shop", false], ["shop", false]]);
    cover.act("stop");
    expect(stops).toEqual(["shop"]);
  });

  it("brings VENOM back for a question, covers again after the answer, and opens VENOM at the end", () => {
    begin();
    cover.follow(build("asking"));
    expect([shown, small]).toEqual([false, false]);
    cover.follow(build("building"));
    expect([shown, small]).toEqual([true, true]);
    cover.follow(build("done"));
    expect([shown, small, cover.view]).toEqual([false, false, null]);
  });

  it("does not take the screen from her when the work ends in the corner", () => {
    begin();
    cover.act("corner");
    cover.follow(build("done"));
    expect([shown, small]).toEqual([true, true]);
    cover.act("open");
    expect([shown, small, cover.view]).toEqual([false, false, null]);
  });

  it("goes to the corner when she opens VENOM herself", () => {
    begin();
    main.restore();
    expect([shown, cover.view?.size]).toEqual([false, "mini"]);
    main.minimize();
    expect([shown, bounds?.width]).toEqual([true, 128]);
  });

  it("stays in front while VENOM's hands work behind it, out of their pictures and out of the way of their clicks", async () => {
    begin();
    main.restore();
    cover.act("open");
    await cover.behind(async () => {
      cover.follow(build("building"));
      expect([shown, small, bounds, hiddenFromPictures, passes]).toEqual([true, true, area, true, true]);
      cover.act("touch");
      expect(passes).toBe(false);
      cover.stepAside(true);
      expect(passes).toBe(true);
      cover.stepAside(false);
      cover.act("leave");
      expect(passes).toBe(true);
    });
    expect([shown, cover.view?.size, hiddenFromPictures, passes]).toEqual([true, "full", false, false]);
    await cover.unseen(async () => expect(hiddenFromPictures).toBe(true));
    expect(hiddenFromPictures).toBe(false);
  });

  it("keeps the screen work of a job to itself, and lets the tasks of the chat through", async () => {
    begin();
    await cover.behind(async () => {
      expect(cover.watch(taskEvent("chat", false))).toBe(false);
      expect(cover.watch(taskEvent("piece", true))).toBe(true);
      expect(cover.view?.hands?.task.id).toBe("piece");
      expect(cover.watch(moveEvent("chat", "done"))).toBe(false);
      expect(cover.watch(moveEvent("piece", "running"))).toBe(true);
      expect(cover.view?.hands?.moves).toHaveLength(1);
      expect(cover.watch(taskEvent("piece", true, "completed"))).toBe(true);
      expect(cover.view?.hands).toBeNull();
    });
  });

  it("comes forward, ready for her hand, when money or a password needs her", async () => {
    begin();
    cover.act("corner");
    await cover.behind(async () => {
      cover.watch(taskEvent("piece", true));
      expect([bounds?.width, passes]).toEqual([128, true]);
      cover.watch(moveEvent("piece", "asking"));
      cover.watch(taskEvent("piece", true, "awaiting_confirmation"));
      expect([bounds, passes]).toEqual([area, false]);
      cover.watch(moveEvent("piece", "running"));
      cover.watch(taskEvent("piece", true));
      expect(passes).toBe(true);
      expect(cover.sealed(true)).toBe(true);
      expect(passes).toBe(false);
      expect(cover.sealed(false)).toBe(true);
      expect(passes).toBe(true);
    });
    expect(cover.sealed(true)).toBe(false);
  });

  it("never traps her when its picture breaks", () => {
    begin();
    cover.broken();
    expect([shown, small]).toEqual([false, false]);
    small = true;
    cover.follow(build("building"));
    cover.mainChanged();
    expect([shown, made]).toEqual([false, 1]);
  });
});
