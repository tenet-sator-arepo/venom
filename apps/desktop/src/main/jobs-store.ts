import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as rest } from "node:timers/promises";
import { Comprehension } from "@venom/contracts";
import type { Job, JobRun, NewJob, SavedLink } from "../shared/bridge.ts";
import { soundCalendar, withoutJob, type JobCalendar } from "../shared/job-calendar.ts";

const jobsLimit = 200;
const titleLimit = 70;
const linksLimit = 20;
const swapTries = 6;

export const jobTones = 6;

const writing = new Map<string, Promise<unknown>>();

function inTurn<T>(file: string, work: () => Promise<T>): Promise<T> {
  const turn = (writing.get(file) ?? Promise.resolve()).then(work, work);
  writing.set(file, turn);
  return turn;
}

function jobTitle(description: string): string {
  const clean = description.replace(/\s+/gu, " ").trim();
  if (clean === "") {
    return "Untitled job";
  }
  return clean.length > titleLimit ? `${clean.slice(0, titleLimit - 1).trimEnd()}…` : clean;
}

function soundLinks(value: unknown): SavedLink[] {
  const links = Array.isArray(value) ? (value as Partial<SavedLink>[]) : [];
  return links.flatMap((link) => (typeof link?.name === "string" && link.name.trim() !== "" && typeof link.ref === "string" && link.ref.trim() !== "" ? [{ name: link.name, ref: link.ref }] : [])).slice(0, linksLimit);
}

function soundRun(value: unknown): JobRun | null {
  const run = (value ?? {}) as Partial<JobRun>;
  return typeof run.task_id === "string" && typeof run.status === "string" && typeof run.percent === "number" ? { task_id: run.task_id, status: run.status, percent: run.percent } : null;
}

function sound(value: unknown, index: number): Job | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const job = value as Record<string, unknown>;
  if (typeof job["id"] !== "string" || typeof job["title"] !== "string" || typeof job["description"] !== "string" || !Array.isArray(job["files"])) {
    return null;
  }
  const notes = Array.isArray(job["notes"]) ? job["notes"].filter((note): note is string => typeof note === "string") : [];
  const understanding = Comprehension.safeParse(job["understanding"]);
  const tone = typeof job["tone"] === "number" ? job["tone"] : index % jobTones;
  return { ...(job as unknown as Job), notes, links: soundLinks(job["links"]), understanding: understanding.success ? understanding.data : null, tone, last: soundRun(job["last"]) };
}

async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8").catch(() => "");
  try {
    return text === "" ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  const fresh = `${file}.new`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(fresh, JSON.stringify(value, null, 2), "utf8");
  for (let tries = 1; ; tries += 1) {
    try {
      await rename(fresh, file);
      return;
    } catch (error) {
      if (tries === swapTries) {
        throw error;
      }
      await rest(50 * tries);
    }
  }
}

export async function listJobs(file: string): Promise<Job[]> {
  const saved = await readJson(file);
  return Array.isArray(saved) ? saved.map(sound).filter((job): job is Job => job !== null) : [];
}

function freeTone(jobs: readonly Job[]): number {
  const used = Array.from({ length: jobTones }, (_, tone) => jobs.filter((job) => job.tone === tone).length);
  return used.indexOf(Math.min(...used));
}

export function saveJob(file: string, input: NewJob): Promise<Job> {
  return inTurn(file, async () => {
    const jobs = await listJobs(file);
    const job: Job = {
      id: randomUUID(),
      title: jobTitle(input.description),
      description: input.description.trim(),
      folder: input.folder,
      files: input.files,
      notes: input.notes,
      links: soundLinks(input.links),
      understanding: input.understanding,
      tone: freeTone(jobs),
      last: null,
      created_at: new Date().toISOString(),
    };
    await writeJson(file, [job, ...jobs].slice(0, jobsLimit));
    return job;
  });
}

export function changeJob(file: string, id: string, change: Partial<Pick<Job, "understanding" | "last">>): Promise<void> {
  return inTurn(file, async () => {
    const jobs = await listJobs(file);
    if (jobs.some((job) => job.id === id)) {
      await writeJson(
        file,
        jobs.map((job) => (job.id === id ? { ...job, ...change } : job)),
      );
    }
  });
}

export async function changeRun(file: string, run: JobRun): Promise<void> {
  const job = (await listJobs(file)).find((saved) => saved.last?.task_id === run.task_id);
  if (job !== undefined) {
    await changeJob(file, job.id, { last: run });
  }
}

export function removeJob(file: string, id: string): Promise<void> {
  return inTurn(file, async () => {
    const jobs = await listJobs(file);
    await writeJson(
      file,
      jobs.filter((job) => job.id !== id),
    );
  });
}

export async function readPlan(file: string, jobsFile: string): Promise<JobCalendar> {
  const [plan, jobs] = await Promise.all([readJson(file), listJobs(jobsFile)]);
  return soundCalendar(plan, new Set(jobs.map((job) => job.id)));
}

export function savePlan(file: string, plan: unknown, jobsFile: string): Promise<JobCalendar> {
  return inTurn(file, async () => {
    const jobs = await listJobs(jobsFile);
    const kept = soundCalendar(plan, new Set(jobs.map((job) => job.id)));
    await writeJson(file, kept);
    return kept;
  });
}

export function dropFromPlan(file: string, id: string, jobsFile: string): Promise<JobCalendar> {
  return inTurn(file, async () => {
    const kept = withoutJob(await readPlan(file, jobsFile), id);
    await writeJson(file, kept);
    return kept;
  });
}
