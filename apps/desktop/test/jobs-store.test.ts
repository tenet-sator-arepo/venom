import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import type { Comprehension } from "@venom/contracts";
import { listJobs, removeJob, saveJob } from "../src/main/jobs-store.ts";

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
    const saved = await saveJob(file, { description: "Sort my wallet documents", folder: "Downloads/Ovena", files: [{ name: "wallet.pdf", path: "/home/me/Downloads/Ovena/wallet.pdf", kind: "doc" }], notes: [], understanding: null });
    expect(saved.id).not.toBe("");
    expect(saved.title).toBe("Sort my wallet documents");
    expect(saved.files).toHaveLength(1);

    const again = await listJobs(file);
    expect(again).toHaveLength(1);
    expect(again.at(0)?.id).toBe(saved.id);
    expect(again.at(0)?.folder).toBe("Downloads/Ovena");
  });

  it("keeps the newest job first", async () => {
    const first = await saveJob(file, { description: "First", folder: null, files: [], notes: [], understanding: null });
    const second = await saveJob(file, { description: "Second", folder: null, files: [], notes: [], understanding: null });
    const list = await listJobs(file);
    expect(list.map((job) => job.id)).toEqual([second.id, first.id]);
  });

  it("shortens a long description into a title but keeps the full text", async () => {
    const long = "Go through every folder in my downloads and rename each statement by month and year then move them";
    const saved = await saveJob(file, { description: long, folder: null, files: [], notes: [], understanding: null });
    expect(saved.title.length).toBeLessThan(long.length);
    expect(saved.title.endsWith("…")).toBe(true);
    expect(saved.description).toBe(long);
  });

  it("removes a job by id", async () => {
    const keep = await saveJob(file, { description: "Keep", folder: null, files: [], notes: [], understanding: null });
    const drop = await saveJob(file, { description: "Drop", folder: null, files: [], notes: [], understanding: null });
    await removeJob(file, drop.id);
    const list = await listJobs(file);
    expect(list.map((job) => job.id)).toEqual([keep.id]);
  });

  it("ignores a corrupt file instead of throwing", async () => {
    const saved = await saveJob(file, { description: "Good", folder: null, files: [], notes: [], understanding: null });
    await (await import("node:fs/promises")).writeFile(file, "not json at all", "utf8");
    expect(await listJobs(file)).toEqual([]);
    const after = await saveJob(file, { description: "Fresh", folder: null, files: [], notes: [], understanding: null });
    const raw = await readFile(file, "utf8");
    expect(raw).toContain(after.id);
    expect(saved.id).not.toBe(after.id);
  });

  it("keeps her notes and what VENOM understood with the job", async () => {
    const understanding: Comprehension = { goal: "One page on the wallet.", steps: ["Read it all."], deliverable: "A one page summary", sure: 90, files: [], open: [], reply: null, look: [], sources: [], missing: [], sureness: null };
    const saved = await saveJob(file, { description: "Sum up the wallet", folder: null, files: [], notes: ["Plain words only."], understanding });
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
});
