import { z } from "zod";
import { Id, Timestamp } from "./primitives.ts";
import { contracts } from "./registry.ts";

export const advisorLimits = {
  name: 40,
  where: 200,
  browser: 60,
  advisors: 50,
} as const;

const words = (max: number) => z.string().min(1).max(max).regex(/\S/);

export const AdvisorKind = z.enum(["app", "site"]).register(contracts, { id: "AdvisorKind" });

export const Advisor = z
  .strictObject({
    id: Id,
    name: words(advisorLimits.name),
    kind: AdvisorKind,
    where: words(advisorLimits.where),
    browser: words(advisorLimits.browser).nullable(),
    on: z.boolean(),
    place: z.int().min(1),
    asked: z.int().min(0),
    helped: z.int().min(0),
    created_at: Timestamp,
  })
  .register(contracts, { id: "Advisor" });

export const AdvisorList = z
  .strictObject({
    advisors: z.array(Advisor).max(advisorLimits.advisors),
  })
  .register(contracts, { id: "AdvisorList" });

export const AdvisorAdd = z
  .strictObject({
    name: words(advisorLimits.name),
    kind: AdvisorKind,
    where: words(advisorLimits.where),
    browser: words(advisorLimits.browser).nullable().default(null),
  })
  .refine((added) => (added.kind === "site") === (added.browser !== null), "A website needs its browser, and an app has none.")
  .register(contracts, { id: "AdvisorAdd" });

export const AdvisorChange = z
  .strictObject({
    on: z.boolean().optional(),
    place: z.int().min(1).optional(),
    name: words(advisorLimits.name).optional(),
    kind: AdvisorKind.optional(),
    where: words(advisorLimits.where).optional(),
    browser: words(advisorLimits.browser).nullable().optional(),
  })
  .refine((change) => Object.values(change).some((value) => value !== undefined), "Say what to change.")
  .refine((change) => change.kind === undefined || (change.kind === "site") === (change.browser !== undefined && change.browser !== null), "A website needs its browser, and an app has none.")
  .register(contracts, { id: "AdvisorChange" });

export const AdvisorBrief = z
  .strictObject({
    name: words(advisorLimits.name),
    kind: AdvisorKind,
    where: words(advisorLimits.where),
    browser: words(advisorLimits.browser).nullable().default(null),
  })
  .register(contracts, { id: "AdvisorBrief" });

export type AdvisorKind = z.infer<typeof AdvisorKind>;
export type Advisor = z.infer<typeof Advisor>;
export type AdvisorList = z.infer<typeof AdvisorList>;
export type AdvisorAdd = z.infer<typeof AdvisorAdd>;
export type AdvisorChange = z.infer<typeof AdvisorChange>;
export type AdvisorBrief = z.infer<typeof AdvisorBrief>;
