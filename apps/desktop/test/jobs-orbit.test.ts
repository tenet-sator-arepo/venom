import type { Comprehension, Task, TaskStatus } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import type { Job, JobRun } from "../src/shared/bridge.ts";
import { changedBlock, emptyPlan, firstFree, fits, nextWork, placed, planned, soundPlan, spotOf, withDay, withoutJob, type JobPlan } from "../src/shared/job-plan.ts";
import { hourAt, hourWords, orbitJobs, spotAt, startWords, wheelShift, type OrbitSight } from "../src/renderer/src/orbit-view.ts";

const friday = new Date(2026, 11, 25, 8, 24);
const beat = { job: "beat", start: 9, hours: 2 };
const poster = { job: "poster", start: 15, hours: 3 };
const both: JobPlan = withDay(emptyPlan(friday), { week: 0, day: 4 }, [beat, poster]);

describe("the plan of a working day", () => {
  it("never holds more than 5 hours, two jobs at once, or a job past midnight", () => {
    expect(planned([beat, poster])).toBe(5);
    expect(fits([beat, poster], { job: "clips", start: 20, hours: 0.5 })).toBe(false);
    expect(fits([beat], { job: "clips", start: 10.5, hours: 1 })).toBe(false);
    expect(fits([beat], { job: "clips", start: 11, hours: 1 })).toBe(true);
    expect(fits([], { job: "clips", start: 23.5, hours: 1 })).toBe(false);
  });

  it("gives a new job up to 2 hours, less when the day is nearly full, and refuses a full day", () => {
    expect(placed([], "clips", 9)).toEqual([{ job: "clips", start: 9, hours: 2 }]);
    expect(placed([{ ...beat, hours: 4 }], "clips", 14)?.at(-1)).toEqual({ job: "clips", start: 14, hours: 1 });
    expect(placed([beat, poster], "clips", 20)).toBeNull();
    expect(firstFree([beat], "clips")?.at(-1)).toEqual({ job: "clips", start: 11, hours: 2 });
  });

  it("moves or stretches a job only where it fits", () => {
    expect(changedBlock([beat, poster], beat, { ...beat, start: 11 })).toEqual([{ ...beat, start: 11 }, poster]);
    const day = [beat, poster];
    expect(changedBlock(day, beat, { ...beat, hours: 3 })).toBe(day);
  });

  it("repeats one week, and takes turns once the second week has work", () => {
    const nextFriday = new Date(2027, 0, 1);
    expect(spotOf(both, nextFriday)).toEqual({ week: 0, day: 4 });
    const turns = withDay(both, { week: 1, day: 0 }, [beat]);
    expect(spotOf(turns, friday)).toEqual({ week: 0, day: 4 });
    expect(spotOf(turns, nextFriday)).toEqual({ week: 1, day: 4 });
    expect(spotOf(turns, new Date(2027, 0, 8))).toEqual({ week: 0, day: 4 });
  });

  it("knows when a job works next, also while its hours are running", () => {
    expect(nextWork(both, "beat", friday)).toEqual({ days: 0, day: 4, start: 9 });
    expect(nextWork(both, "beat", new Date(2026, 11, 25, 10, 30))).toEqual({ days: 0, day: 4, start: 9 });
    expect(nextWork(both, "beat", new Date(2026, 11, 25, 12, 0))).toEqual({ days: 7, day: 4, start: 9 });
    expect(nextWork(withoutJob(both, "beat"), "beat", friday)).toBeNull();
  });

  it("reads back only sound plans from disk", () => {
    const jobs = new Set(["beat", "poster"]);
    expect(soundPlan(JSON.parse(JSON.stringify(both)), jobs, friday)).toEqual(both);
    expect(soundPlan("broken", jobs, friday)).toEqual(emptyPlan(friday));
    const bent = { from: "2026-12-21", weeks: [[[beat, { job: "gone", start: 12, hours: 1 }, { job: "poster", start: 15, hours: 9 }, null]]] };
    expect(soundPlan(bent, jobs, friday).weeks[0][0]).toEqual([beat]);
  });
});

describe("the orbit", () => {
  it("puts noon at the top and reads the hour back from any spot", () => {
    expect(spotAt(12, 100)).toEqual([310, 210]);
    for (const hour of [0, 6, 9.5, 12, 18, 23]) {
      const [x, y] = spotAt(hour, 200);
      expect(hourAt(x - 310, y - 310)).toBeCloseTo(hour, 5);
    }
    expect(hourWords(9.5)).toBe("9:30");
    expect(wheelShift(0, 5)).toBe(44);
    expect(wheelShift(2, 5)).toBe(0);
  });

  const understanding = { deliverable: "lofi.wav in Downloads" } as Comprehension;
  const job = (id: string, last: JobRun | null = null): Job => ({ id, title: id, description: `Do ${id}`, folder: null, files: [], notes: [], links: [], understanding, tone: 0, last, created_at: "2026-12-25T08:00:00Z" });
  const task = (id: string, status: TaskStatus, more: Partial<Task> = {}) => ({ id, status, checklist: [], asking: null, brief: null, ...more }) as Task;
  const sight = (over: Partial<OrbitSight> = {}): OrbitSight => ({ tasks: new Map(), plan: both, reading: new Set(), now: friday, doing: () => null, asking: () => false, ...over });
  const run = (task_id: string, status: TaskStatus = "running"): JobRun => ({ task_id, status, percent: 0 });

  it("shows the next time of a planned job, and first in, first out for the rest", () => {
    const seen = orbitJobs([job("newest"), job("oldest"), job("beat")], sight());
    expect(seen.map(({ id, when }) => [id, when])).toEqual([["newest", "Number 2 in line"], ["oldest", "Next in line"], ["beat", "Today 9:00"]]);
    expect(seen[0]).toMatchObject({ state: "ready", percent: null, line: "lofi.wav in Downloads" });
  });

  it("follows the running job: its parts, what it does now, a hold and a question", () => {
    const parts = [{ words: "Tempo", state: "done" }, { words: "Drums", state: "now" }] as Task["checklist"];
    const see = (status: TaskStatus, more: Partial<Task> = {}, over: Partial<OrbitSight> = {}) => orbitJobs([job("beat", run("t"))], sight({ tasks: new Map([["t", task("t", status, more)]]), doing: () => "Add soft drums", ...over }))[0];
    expect(see("running", { checklist: parts })).toMatchObject({ state: "working", percent: 50, when: "Working now", line: "Add soft drums" });
    expect(see("awaiting_confirmation")).toMatchObject({ state: "held", when: "On hold" });
    expect(see("awaiting_confirmation", { asking: { question: "Which drums?", choices: [], stuck: null, pause: null } })).toMatchObject({ state: "waiting", line: "Which drums?" });
    expect(see("awaiting_confirmation", {}, { asking: () => true })).toMatchObject({ state: "waiting", when: "Waiting for you" });
    expect(see("failed", { brief: "BandLab is down" })).toMatchObject({ state: "unfinished", line: "BandLab is down" });
  });

  it("remembers how an old job ended, and never says it is working when nobody knows", () => {
    const seen = orbitJobs([job("a", run("x", "completed")), job("b", run("y", "running")), job("c")], sight({ reading: new Set(["c"]) }));
    expect(seen.map(({ state, when }) => [state, when])).toEqual([["done", "Done"], ["unfinished", "Did not finish"], ["reading", "Reading it"]]);
    expect(seen.map(({ state }) => startWords(state))).toEqual(["Do it again", "Carry on", "Start"]);
  });
});
