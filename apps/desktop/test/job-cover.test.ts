import { beforeEach, describe, expect, it } from "vitest";
import { JobCover, type CoverWindow } from "../src/main/job-cover.ts";
import type { MainWindow, WorkArea } from "../src/main/companion.ts";
import type { BuildState, BuildView, CoverView } from "../src/shared/build-view.ts";

const area: WorkArea = { x: 0, y: 0, width: 1536, height: 816 };
const build = (state: BuildState, job = "shop"): BuildView => ({ job, name: "Shop", state, percent: 6, line: "", folder: "", facts: 0, unproved: 0, parts: [], need: null, remarks: [], trouble: null, ideas: [], live: null, ask: null, stand: null, held: "no", stage: null });

let bounds: WorkArea | null = null;
let shown = false;
let secret: boolean[] = [];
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
  setContentProtection: (on) => void secret.push(on),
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
  [bounds, shown, secret, made, small, holds, stops, told] = [null, false, [], 0, false, [], [], []];
  cover = new JobCover({ create: () => ((made += 1), popup), main: () => main, workArea: () => area, hold: (job, on) => (holds.push([job, on]), { ok: true }), stop: (job) => void stops.push(job), changed: (view) => void told.push(view), unseenMs: 1 });
});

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

  it("is out of the way while VENOM's hands work, and out of the picture while it looks", async () => {
    begin();
    await cover.out(async () => {
      cover.follow(build("building"));
      expect(shown).toBe(false);
    });
    expect([shown, cover.view?.size]).toEqual([true, "mini"]);
    await cover.unseen(async () => expect(secret).toEqual([true]));
    expect(secret).toEqual([true, false]);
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
