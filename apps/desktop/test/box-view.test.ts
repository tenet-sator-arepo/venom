import type { BuildNeed, Task } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { boxKey, boxPercent, coverNow, leafOf, miniWords, nextLeaf, planPercent, planThings } from "../src/renderer/src/box-view.ts";
import { handsJob } from "../src/renderer/src/use-job-hands.ts";
import { worldJobs, type WorldJob } from "../src/renderer/src/world-view.ts";
import type { Job, JobRun } from "../src/shared/bridge.ts";
import { handsStarting, type BuildView, type LiveAct } from "../src/shared/build-view.ts";
import { emptyCalendar } from "../src/shared/job-calendar.ts";

const job = (last: JobRun | null = null): Job => ({ id: "shop", title: "Shop", description: "Shop", folder: null, files: [], notes: [], links: [], understanding: null, tone: 2, last, created_at: "" });
const parts = [{ name: "Core", result: "", done: 3, total: 45 }];
const build = (more: Partial<BuildView> = {}): BuildView => ({ job: "shop", name: "Shop", state: "building", percent: 6, line: "Line", folder: "", facts: 0, unproved: 0, parts, need: null, remarks: [], trouble: null, ideas: [], live: null, ask: null, stand: null, held: "no", stage: null, ...more });
const see = (more: Partial<BuildView> | null, last: JobRun | null = null): WorldJob => {
  const [seen] = worldJobs([job(last)], { tasks: new Map(last?.status === "running" ? [[last.task_id, { id: last.task_id, status: "running", checklist: [], asking: null, brief: null } as unknown as Task]] : []), builds: more === null ? [] : [build(more)], calendar: emptyCalendar, reading: new Set(), now: new Date(), doing: () => null, asking: () => false });
  if (seen === undefined) {
    throw new Error("The job is missing.");
  }
  return seen;
};
const word = (more: Partial<BuildView> | null, last: JobRun | null = null) => [boxKey(see(more, last)).word, boxKey(see(more, last)).press];
const need: BuildNeed = { key: "MAP", name: "Map key", why: "", page: "https://example.com", steps: [] };

describe("the job boxes", () => {
  it("has one button that always says the next thing to do", () => {
    expect(word(null)).toEqual(["Plan", "start"]);
    expect(word({ state: "planning", parts: [] })).toEqual(["Planning", null]);
    expect(word({ state: "planning" })).toEqual(["Adding", null]);
    expect(word({ state: "asking", parts: [] })).toEqual(["Choose", null]);
    expect(word({ state: "ready" })).toEqual(["Start", "start"]);
    expect(word({})).toEqual(["Working", "show"]);
    expect(word({ held: "yes" })).toEqual(["Paused", "show"]);
    expect(word({ state: "stopped" })).toEqual(["Continue", "start"]);
    expect(word({ state: "stopped", parts: [] })).toEqual(["Plan", "start"]);
    expect(word({ state: "needs", need })).toEqual(["Get the key", "guide"]);
    expect(word({ state: "done" })).toEqual(["Open", "folder"]);
    expect(word(null, { task_id: "t", status: "running", percent: 0 })).toEqual(["Watch", "watch"]);
    expect(word(null, { task_id: "t", status: "completed", percent: 100 })).toEqual(["Do it again", "start"]);
  });

  it("shows three jobs at a time and brings the others", () => {
    const six = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
    expect([leafOf(six, "c"), leafOf(six, "d"), leafOf(six, null)]).toEqual([0, 1, 0]);
    expect([nextLeaf(0, 3), nextLeaf(0, 5), nextLeaf(1, 5)]).toEqual([null, { leaf: 1, words: "Next 2" }, { leaf: 0, words: "First 3" }]);
  });

  it("counts the plan up and never says it is finished before it is", () => {
    let last = -1;
    for (const [at, began] of [[0, 0], [1, 5000], [2, 9000], [3, 30_000]] as const) {
      for (const spent of [0, 1000, 4000]) {
        const percent = planPercent(planThings({ at, began }, began + spent));
        expect(percent).toBeGreaterThanOrEqual(last);
        last = percent;
      }
    }
    expect(planPercent(planThings({ at: 3, began: 0 }, 3_600_000))).toBeLessThan(100);
    expect(boxPercent(see(null), 0)).toBeNull();
    expect(boxPercent(see({ state: "planning", percent: 0 }), 0)).toBeNull();
    expect(boxPercent(see({ state: "stopped" }), 0)).toBe(6);
  });

  it("tells in the popup what VENOM does now, and when it pauses", () => {
    const live = (act: LiveAct, words: string): Partial<BuildView> => ({ live: { piece: "Seed data", began: 0, front: true, hands: null, printed: "", steps: [{ act: "read", words: "Read a.ts", state: "done" }, { act, words, state: "now" }] } });
    expect(coverNow(build(live("write", "Change src/a.ts")))).toEqual({ act: "write", word: "Writing", detail: "src/a.ts" });
    expect(coverNow(build(live("think", "Thinking about the next step")))).toEqual({ act: "think", word: "Thinking", detail: "Seed data" });
    expect(coverNow(build({ ...live("run", "Run npm test"), held: "soon" }))).toMatchObject({ word: "Pausing", detail: "After this step: npm test" });
    expect(coverNow(build({ ...live("run", "Run npm test"), held: "yes" })).word).toBe("Paused. Your turn");
    expect([build(), build({ held: "yes" }), build({ state: "asking" }), build({ state: "needs" }), build({ state: "done" }), build({ state: "stopped" })].map(miniWords)).toEqual(["Working", "Paused", "Asks you", "Needs a key", "Done", "Stopped"]);
  });

  it("knows the screen work of a job from the first moment, and never takes a chat task for it", () => {
    const at = (hands: string | null) => [build({ live: { piece: "Open BandLab", began: 0, front: true, hands, printed: "", steps: [] } })];
    expect(handsJob(at(handsStarting), "new", new Set())?.name).toBe("Shop");
    expect(handsJob(at("new"), "new", new Set(["new"]))?.name).toBe("Shop");
    expect(handsJob(at(handsStarting), "old", new Set(["old"]))).toBeNull();
    expect(handsJob(at("new"), "chat", new Set())).toBeNull();
    expect(handsJob(at(null), "chat", new Set())).toBeNull();
  });
});
