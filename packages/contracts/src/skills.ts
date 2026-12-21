import { z } from "zod";
import { Id, Timestamp } from "./primitives.ts";
import { contracts } from "./registry.ts";

export const skillLimits = { name: 80, purpose: 400, steps: 12, step: 300, tricks: 10, trick: 240, sources: 12, ref: 2048, title: 260, taught: 15_000, known: 3, briefs: 3, skills: 300 } as const;

const said = (limit: number) => z.string().min(1).max(limit).regex(/\S/);

export const SkillSourceKind = z.enum(["video", "text", "job"]).register(contracts, { id: "SkillSourceKind" });

export const SkillSource = z
  .strictObject({
    kind: SkillSourceKind,
    ref: said(skillLimits.ref),
    title: said(skillLimits.title),
  })
  .register(contracts, { id: "SkillSource" });

export const SkillDraft = z
  .strictObject({
    name: said(skillLimits.name),
    purpose: said(skillLimits.purpose),
    steps: z.array(said(skillLimits.step)).min(1).max(skillLimits.steps),
    tricks: z.array(said(skillLimits.trick)).max(skillLimits.tricks),
  })
  .register(contracts, { id: "SkillDraft" });

export const Skill = z
  .strictObject({
    id: Id,
    name: said(skillLimits.name),
    purpose: said(skillLimits.purpose),
    steps: z.array(said(skillLimits.step)).min(1).max(skillLimits.steps),
    tricks: z.array(said(skillLimits.trick)).max(skillLimits.tricks),
    sources: z.array(SkillSource).max(skillLimits.sources),
    version: z.int().min(1),
    created_at: Timestamp,
    updated_at: Timestamp,
  })
  .register(contracts, { id: "Skill" });

export const SkillList = z.strictObject({ skills: z.array(Skill).max(skillLimits.skills) }).register(contracts, { id: "SkillList" });

export const LearnSkill = z
  .strictObject({
    taught: said(skillLimits.taught),
    source: SkillSource,
  })
  .register(contracts, { id: "LearnSkill" });

export const SkillLearned = z
  .strictObject({
    action: z.enum(["new", "added", "none"]),
    skill: Skill.nullable(),
  })
  .register(contracts, { id: "SkillLearned" });

export type SkillSourceKind = z.infer<typeof SkillSourceKind>;
export type SkillSource = z.infer<typeof SkillSource>;
export type SkillDraft = z.infer<typeof SkillDraft>;
export type Skill = z.infer<typeof Skill>;
export type SkillList = z.infer<typeof SkillList>;
export type LearnSkill = z.infer<typeof LearnSkill>;
export type SkillLearned = z.infer<typeof SkillLearned>;
