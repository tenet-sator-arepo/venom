import { comprehendLimits, goalLimits, jobLimits, type JobSource, type StartJob, type Task } from "@venom/contracts";
import type { Job, JobRun } from "../shared/bridge.ts";

function clip(text: string, limit: number): string {
  const clean = text.trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
}

function sourcesOf(job: Job): JobSource[] {
  const places = new Map([...job.files.map((file) => [file.name, file.path] as const), ...job.links.map((link) => [link.name, link.ref] as const)]);
  const read = job.understanding?.files ?? [];
  const known = new Set(read.map((file) => file.name));
  let room: number = jobLimits.facts;
  const told = read.map((file): JobSource => {
    room -= file.about.length;
    const points = file.points.filter((point) => (room -= point.length) >= 0);
    return { name: file.name, where: places.get(file.name) ?? null, about: file.about, points };
  });
  const rest = [...places].filter(([name]) => !known.has(name)).map(([name, where]): JobSource => ({ name, where, about: null, points: [] }));
  return [...told, ...rest].map((source) => ({ ...source, name: clip(source.name, jobLimits.name) })).slice(0, jobLimits.sources);
}

export function startOf(job: Job): StartJob {
  return {
    goal: job.description.slice(0, comprehendLimits.job),
    title: clip(job.title, goalLimits.title),
    brief: {
      plan: [...(job.understanding?.steps ?? [])],
      deliverable: job.understanding?.deliverable ?? null,
      notes: job.notes.map((note) => clip(note, jobLimits.note)).filter((note) => note !== "").slice(-jobLimits.notes),
      sources: sourcesOf(job),
    },
    resumes: job.last === null || job.last.status === "completed" ? null : job.last.task_id,
    part: false,
  };
}

export function percentOf(task: Pick<Task, "status" | "checklist">): number {
  if (task.status === "completed") {
    return 100;
  }
  const done = task.checklist.filter((step) => step.state === "done").length;
  return task.checklist.length === 0 ? 0 : Math.round((done / task.checklist.length) * 100);
}

export function runOf(task: Task): JobRun {
  return { task_id: task.id, status: task.status, percent: percentOf(task) };
}
