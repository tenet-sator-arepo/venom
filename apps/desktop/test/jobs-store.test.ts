import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import type { Comprehension, Task } from "@venom/contracts";
import { runOf, startOf } from "../src/main/job-start.ts";
import { changeJob, changeRun, dropFromPlan, jobTones, listJobs, readPlan, removeJob, saveJob, savePlan } from "../src/main/jobs-store.ts";
import { dayPlan, emptyCalendar, withDay } from "../src/shared/job-calendar.ts";

describe("jobs-store", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "venom-jobs-"));
    file = join(dir, "nested", "jobs.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("starts empty when there is no file", async () => {
    expect(await listJobs(file)).toEqual([]);
  });

  it("saves a job and reads it back from disk", async () => {
    const saved = await saveJob(file, { description: "Sort my wallet documents", folder: "Downloads/Ovena", files: [{ name: "wallet.pdf", path: "/home/me/Downloads/Ovena/wallet.pdf", kind: "doc" }], notes: [], links: [], understanding: null });
    expect(saved.id).not.toBe("");
    expect(saved.title).toBe("Sort my wallet documents");
    expect(saved.files).toHaveLength(1);

    const again = await listJobs(file);
    expect(again).toHaveLength(1);
    expect(again.at(0)?.id).toBe(saved.id);
    expect(again.at(0)?.folder).toBe("Downloads/Ovena");
  });

  it("keeps the newest job first", async () => {
    const first = await saveJob(file, { description: "First", folder: null, files: [], notes: [], links: [], understanding: null });
    const second = await saveJob(file, { description: "Second", folder: null, files: [], notes: [], links: [], understanding: null });
    const list = await listJobs(file);
    expect(list.map((job) => job.id)).toEqual([second.id, first.id]);
  });

  it("shortens a long description into a title but keeps the full text", async () => {
    const long = "Go through every folder in my downloads and rename each statement by month and year then move them";
    const saved = await saveJob(file, { description: long, folder: null, files: [], notes: [], links: [], understanding: null });
    expect(saved.title.length).toBeLessThan(long.length);
    expect(saved.title.endsWith("…")).toBe(true);
    expect(saved.description).toBe(long);
  });

  it("removes a job by id", async () => {
    const keep = await saveJob(file, { description: "Keep", folder: null, files: [], notes: [], links: [], understanding: null });
    const drop = await saveJob(file, { description: "Drop", folder: null, files: [], notes: [], links: [], understanding: null });
    await removeJob(file, drop.id);
    const list = await listJobs(file);
    expect(list.map((job) => job.id)).toEqual([keep.id]);
  });

  it("ignores a corrupt file instead of throwing", async () => {
    const saved = await saveJob(file, { description: "Good", folder: null, files: [], notes: [], links: [], understanding: null });
    await (await import("node:fs/promises")).writeFile(file, "not json at all", "utf8");
    expect(await listJobs(file)).toEqual([]);
    const after = await saveJob(file, { description: "Fresh", folder: null, files: [], notes: [], links: [], understanding: null });
    const raw = await readFile(file, "utf8");
    expect(raw).toContain(after.id);
    expect(saved.id).not.toBe(after.id);
  });

  it("keeps her notes and what VENOM understood with the job", async () => {
    const understanding: Comprehension = { goal: "One page on the wallet.", steps: ["Read it all."], deliverable: "A one page summary", sure: 90, files: [], open: [], reply: null, look: [], sources: [], missing: [], sureness: null };
    const saved = await saveJob(file, { description: "Sum up the wallet", folder: null, files: [], notes: ["Plain words only."], links: [], understanding });
    const again = await listJobs(file);
    expect(again.at(0)).toMatchObject({ id: saved.id, notes: ["Plain words only."], understanding: { sure: 90 } });
  });

  it("reads jobs saved before notes existed and drops a broken understanding", async () => {
    await mkdir(join(dir, "nested"), { recursive: true });
    await writeFile(file, JSON.stringify([{ id: "old", title: "Old", description: "Old", folder: null, files: [], created_at: "2026-12-18T00:00:00Z" }, { id: "bent", title: "Bent", description: "Bent", folder: null, files: [], notes: ["Keep it short.", 7], understanding: { goal: "" }, created_at: "2026-12-18T00:00:00Z" }]), "utf8");
    const list = await listJobs(file);
    expect(list.map((job) => [job.id, job.notes, job.understanding])).toEqual([
      ["old", [], null],
      ["bent", ["Keep it short."], null],
    ]);
  });

  const fresh = (description: string) => ({ description, folder: null, files: [], notes: [], links: [], understanding: null });
  const understanding: Comprehension = { goal: "A slow beat.", steps: ["Set the tempo.", "Add drums."], deliverable: "lofi.wav in Downloads", sure: 91, files: [{ name: "Chords", about: "Warm chords.", points: ["Use seventh chords"], sections: [] }], open: [], reply: null, look: [], sources: [], missing: [], sureness: null };

  it("loses no job when many are saved at the same moment, and gives them different colours", async () => {
    await Promise.all(Array.from({ length: jobTones }, (_, index) => saveJob(file, fresh(`Job ${index}`))));
    const list = await listJobs(file);
    expect(list).toHaveLength(jobTones);
    expect(new Set(list.map((job) => job.tone)).size).toBe(jobTones);
  });

  it("says so when a job cannot be saved, instead of losing it silently", async () => {
    await writeFile(join(dir, "nested"), "a file where the folder should be", "utf8");
    await expect(saveJob(file, fresh("Beat"))).rejects.toThrow();
  });

  it("adds what VENOM understood after the job was already saved", async () => {
    const saved = await saveJob(file, fresh("Beat"));
    await changeJob(file, saved.id, { understanding });
    expect((await listJobs(file)).at(0)).toMatchObject({ id: saved.id, understanding: { sure: 91 } });
  });

  it("starts a job with its plan, notes and sources, and picks it up again when it did not finish", async () => {
    const saved = await saveJob(file, { ...fresh("Make a beat"), files: [{ name: "drums.wav", path: "C:/drums.wav", kind: "other" }], notes: ["Keep it slow."], links: [{ name: "Chords", ref: "https://example.com/chords" }], understanding });
    expect(startOf(saved)).toEqual({
      goal: "Make a beat",
      title: "Make a beat",
      brief: {
        plan: understanding.steps,
        deliverable: "lofi.wav in Downloads",
        notes: ["Keep it slow."],
        sources: [
          { name: "Chords", where: "https://example.com/chords", about: "Warm chords.", points: ["Use seventh chords"] },
          { name: "drums.wav", where: "C:/drums.wav", about: null, points: [] },
        ],
      },
      resumes: null,
      part: false,
    });
    const task = { id: "t1", status: "failed", checklist: [{ words: "Tempo", state: "done" }, { words: "Drums", state: "now" }] } as unknown as Task;
    await changeJob(file, saved.id, { last: { task_id: "t1", status: "running", percent: 0 } });
    await changeRun(file, runOf(task));
    const [stopped] = await listJobs(file);
    expect(stopped?.last).toEqual({ task_id: "t1", status: "failed", percent: 50 });
    expect(stopped === undefined ? null : startOf(stopped).resumes).toBe("t1");
    await changeRun(file, { task_id: "t1", status: "completed", percent: 100 });
    const [finished] = await listJobs(file);
    expect(finished === undefined ? null : startOf(finished).resumes).toBeNull();
  });

  it("keeps the plan of the days and takes a deleted job out of it", async () => {
    const planFile = join(dir, "nested", "job-plan.json");
    const beat = await saveJob(file, fresh("Beat"));
    const poster = await saveJob(file, fresh("Poster"));
    const day = [{ job: beat.id, start: 540, minutes: 120 }, { job: poster.id, start: 900, minutes: 180 }];
    const today = new Date();
    await savePlan(planFile, { ...withDay(emptyCalendar, today, day), queue: [{ job: beat.id, minutes: 15 }] }, file);
    expect(dayPlan(await readPlan(planFile, file), today)).toEqual(day);
    await removeJob(file, beat.id);
    await dropFromPlan(planFile, beat.id, file);
    const left = await readPlan(planFile, file);
    expect(dayPlan(left, today)).toEqual([day[1]]);
    expect(left.queue).toEqual([]);
  });
});
