import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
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

function sound(value: unknown): value is Job {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const job = value as Record<string, unknown>;
  return typeof job["id"] === "string" && typeof job["title"] === "string" && typeof job["description"] === "string" && Array.isArray(job["files"]);
}

export async function listJobs(file: string): Promise<Job[]> {
  const text = await readFile(file, "utf8").catch(() => "");
  if (text === "") {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter(sound) : [];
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
