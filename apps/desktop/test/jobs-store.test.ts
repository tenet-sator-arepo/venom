import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listJobs, removeJob, saveJob } from "../src/main/jobs-store.ts";

describe("jobs-store", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "venom-jobs-"));
    file = join(dir, "nested", "jobs.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("starts empty when there is no file", async () => {
    expect(await listJobs(file)).toEqual([]);
  });

  it("saves a job and reads it back from disk", async () => {
    const saved = await saveJob(file, { description: "Sort my wallet documents", folder: "Downloads/Ovena", files: [{ name: "wallet.pdf", path: "/home/me/Downloads/Ovena/wallet.pdf", kind: "doc" }] });
    expect(saved.id).not.toBe("");
    expect(saved.title).toBe("Sort my wallet documents");
    expect(saved.files).toHaveLength(1);

    const again = await listJobs(file);
    expect(again).toHaveLength(1);
    expect(again.at(0)?.id).toBe(saved.id);
    expect(again.at(0)?.folder).toBe("Downloads/Ovena");
  });

  it("keeps the newest job first", async () => {
    const first = await saveJob(file, { description: "First", folder: null, files: [] });
    const second = await saveJob(file, { description: "Second", folder: null, files: [] });
    const list = await listJobs(file);
    expect(list.map((job) => job.id)).toEqual([second.id, first.id]);
  });

  it("shortens a long description into a title but keeps the full text", async () => {
    const long = "Go through every folder in my downloads and rename each statement by month and year then move them";
    const saved = await saveJob(file, { description: long, folder: null, files: [] });
    expect(saved.title.length).toBeLessThan(long.length);
    expect(saved.title.endsWith("…")).toBe(true);
    expect(saved.description).toBe(long);
  });

  it("removes a job by id", async () => {
    const keep = await saveJob(file, { description: "Keep", folder: null, files: [] });
    const drop = await saveJob(file, { description: "Drop", folder: null, files: [] });
    await removeJob(file, drop.id);
    const list = await listJobs(file);
    expect(list.map((job) => job.id)).toEqual([keep.id]);
  });

  it("ignores a corrupt file instead of throwing", async () => {
    const saved = await saveJob(file, { description: "Good", folder: null, files: [] });
    await (await import("node:fs/promises")).writeFile(file, "not json at all", "utf8");
    expect(await listJobs(file)).toEqual([]);
    const after = await saveJob(file, { description: "Fresh", folder: null, files: [] });
    const raw = await readFile(file, "utf8");
    expect(raw).toContain(after.id);
    expect(saved.id).not.toBe(after.id);
  });
});
