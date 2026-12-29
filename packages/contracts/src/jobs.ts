import { z } from "zod";
import { MessageText } from "./gateway.ts";
import { Id } from "./primitives.ts";
import { goalLimits } from "./records.ts";
import { contracts } from "./registry.ts";

export const jobLimits = { hoursADay: 5, moves: 200, plan: 8, step: 300, notes: 20, note: 600, sources: 16, name: 260, where: 2048, about: 600, points: 12, point: 300, facts: 8000 } as const;

export const heardReplies = { guided: "Got it. I will use that in my next move.", agreed: "Okay, carrying on.", answered: "Got it, carrying on with that." } as const;

const said = (limit: number) => z.string().min(1).max(limit).regex(/\S/);

export const JobSource = z
  .strictObject({
    name: said(jobLimits.name),
    where: said(jobLimits.where).nullable(),
    about: said(jobLimits.about).nullable(),
    points: z.array(said(jobLimits.point)).max(jobLimits.points),
  })
  .register(contracts, { id: "JobSource" });

export const JobBrief = z
  .strictObject({
    plan: z.array(said(jobLimits.step)).max(jobLimits.plan),
    deliverable: said(jobLimits.step).nullable(),
    notes: z.array(said(jobLimits.note)).max(jobLimits.notes),
    sources: z.array(JobSource).max(jobLimits.sources),
  })
  .register(contracts, { id: "JobBrief" });

export const StartJob = z
  .strictObject({
    goal: MessageText,
    title: said(goalLimits.title),
    brief: JobBrief,
    resumes: Id.nullable(),
    part: z.boolean().default(false),
  })
  .register(contracts, { id: "StartJob" });

export type JobSource = z.infer<typeof JobSource>;
export type JobBrief = z.infer<typeof JobBrief>;
export type StartJob = z.infer<typeof StartJob>;
