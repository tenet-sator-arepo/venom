import type { Comprehension, Task, TaskStatus } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { cityOf, isActive, shortName, startWords, worldJobs, type WorldSight } from "../src/renderer/src/world-view.ts";
import type { Job, JobRun } from "../src/shared/bridge.ts";
import { withBuild, type BuildView } from "../src/shared/build-view.ts";
import { emptyCalendar, withDay } from "../src/shared/job-calendar.ts";

const now = new Date(2026, 11, 26, 8, 0);
const job = (id: string, last: JobRun | null = null): Job => ({ id, title: id, description: `Do ${id}`, folder: null, files: [], notes: [], links: [], understanding: { deliverable: "song.wav" } as Comprehension, tone: 1, last, created_at: "2026-12-26T08:00:00Z" });
const task = (id: string, status: TaskStatus, more: Partial<Task> = {}) => ({ id, status, checklist: [], asking: null, brief: null, ...more }) as Task;
const build = (more: Partial<BuildView> = {}): BuildView => ({ job: "wallet", name: "Ovenna Wallet", state: "building", percent: 25, line: "Writing the ledger", folder: "x", facts: 3, unproved: 0, parts: [{ name: "Core", result: "Works", done: 5, total: 20 }], need: null, remarks: [], trouble: null, ideas: [], live: null, ask: null, stand: null, ...more });
const sight = (more: Partial<WorldSight> = {}): WorldSight => ({ tasks: new Map(), builds: [], calendar: emptyCalendar, reading: new Set(), now, doing: () => null, asking: () => false, ...more });
const see = (one: Job, more: Partial<WorldSight> = {}) => worldJobs([one], sight(more))[0];

describe("jobs as buildings", () => {
  it("grows a building with one floor for each piece, and never tops it out before it is done", () => {
    expect(see(job("wallet"), { builds: [build()] })).toMatchObject({ title: "Ovenna Wallet", floors: 20, built: 5, state: "working", when: "25% built", line: "Writing the ledger" });
    expect(see(job("wallet"), { builds: [build({ percent: 99, parts: [{ name: "Core", result: "", done: 159, total: 160 }] })] })).toMatchObject({ floors: 44, built: 43 });
    expect(see(job("wallet"), { builds: [build({ state: "done", percent: 100 })] })).toMatchObject({ built: 20, state: "done", when: "Done" });
  });

  it("shows what a build waits for, and what a stopped one can do", () => {
    const need = { key: "MAP_KEY", name: "Map key", why: "Maps", page: "https://example.com", steps: [{ say: "Copy it", personal: true }] };
    expect(see(job("wallet"), { builds: [build({ state: "needs", need })] })).toMatchObject({ state: "waiting", need: { name: "Map key" } });
    const stopped = see(job("wallet"), { builds: [build({ state: "stopped" })] });
    expect(stopped).toMatchObject({ state: "unfinished", when: "Not finished" });
    expect([startWords("unfinished"), startWords("ready"), startWords("done")]).toEqual(["Continue", "Start", "Do it again"]);
    expect([startWords("unfinished", false), startWords("ready", false)]).toEqual(["Make the plan", "Make the plan"]);
    expect(see(job("wallet"))).toMatchObject({ planned: false, when: "No plan yet" });
    expect(see(job("wallet"), { builds: [build({ state: "ready", percent: 0 })] })).toMatchObject({ planned: true, state: "ready", when: "The plan is ready" });
    expect([isActive("waiting"), isActive("unfinished")]).toEqual([true, false]);
  });

  it("follows a job on the screen, and leaves the workshop's view out of it", () => {
    const run: JobRun = { task_id: "t", status: "running", percent: 0 };
    const checklist = [{ words: "Tempo", state: "done" }, { words: "Drums", state: "now" }] as Task["checklist"];
    const screen = (status: TaskStatus, more: Partial<Task> = {}) => see(job("beat", run), { builds: [build({ job: "beat", state: "done" })], tasks: new Map([["t", task("t", status, more)]]), doing: () => "Add soft drums" });
    expect(screen("running", { checklist })).toMatchObject({ state: "working", percent: 50, line: "Add soft drums", taskId: "t" });
    expect(screen("awaiting_confirmation")).toMatchObject({ state: "held" });
    expect(screen("awaiting_confirmation", { asking: { question: "Which drums?", choices: [], stuck: null, pause: null } })).toMatchObject({ state: "waiting", line: "Which drums?" });
    expect(screen("failed", { brief: "BandLab is down" })).toMatchObject({ state: "unfinished", line: "BandLab is down" });
    expect(see(job("beat", { ...run, status: "completed" }))).toMatchObject({ state: "done", percent: 100 });
    expect(see(job("beat"), { reading: new Set(["beat"]) })).toMatchObject({ state: "reading" });
  });

  it("says when a planned job works next, and keeps the chosen job in the city", () => {
    const calendar = withDay(emptyCalendar, now, [{ job: "beat", start: 555, minutes: 60 }]);
    expect(see(job("beat"), { calendar })).toMatchObject({ state: "ready", when: "Today 9:15", line: "song.wav" });
    const many = worldJobs(Array.from({ length: 14 }, (_, index) => job(`job ${index}`)), sight());
    expect(cityOf(many, null)).toHaveLength(9);
    expect(cityOf(many, "job 12").at(-1)?.id).toBe("job 12");
    expect(shortName("Develop the full Ovenna digital wallet", 12)).toBe("Develop the…");
    expect(withBuild([build()], build({ percent: 30 })).map((view) => view.percent)).toEqual([30]);
  });
});
