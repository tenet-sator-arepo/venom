import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Comprehension } from "@venom/contracts";
import type { Job, NewJob } from "../shared/bridge.ts";

const jobsLimit = 200;
const titleLimit = 70;

function jobTitle(description: string): string {
  const clean = description.replace(/\s+/gu, " ").trim();
  if (clean === "") {
    return "Untitled job";
  }
  return clean.length > titleLimit ? `${clean.slice(0, titleLimit - 1).trimEnd()}…` : clean;
}

function sound(value: unknown): Job | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const job = value as Record<string, unknown>;
  if (typeof job["id"] !== "string" || typeof job["title"] !== "string" || typeof job["description"] !== "string" || !Array.isArray(job["files"])) {
    return null;
  }
  const notes = Array.isArray(job["notes"]) ? job["notes"].filter((note): note is string => typeof note === "string") : [];
  const understanding = Comprehension.safeParse(job["understanding"]);
  return { ...(job as unknown as Job), notes, understanding: understanding.success ? understanding.data : null };
}

export async function listJobs(file: string): Promise<Job[]> {
  const text = await readFile(file, "utf8").catch(() => "");
  if (text === "") {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.map(sound).filter((job): job is Job => job !== null) : [];
  } catch {
    return [];
  }
}

async function writeJobs(file: string, jobs: readonly Job[]): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(jobs, null, 2), "utf8");
}

export async function saveJob(file: string, input: NewJob): Promise<Job> {
  const job: Job = {
    id: randomUUID(),
    title: jobTitle(input.description),
    description: input.description.trim(),
    folder: input.folder,
    files: input.files,
    notes: input.notes,
    understanding: input.understanding,
    created_at: new Date().toISOString(),
  };
  const jobs = await listJobs(file);
  await writeJobs(file, [job, ...jobs].slice(0, jobsLimit));
  return job;
}

export async function removeJob(file: string, id: string): Promise<void> {
  const jobs = await listJobs(file);
  await writeJobs(
    file,
    jobs.filter((job) => job.id !== id),
  );
}
