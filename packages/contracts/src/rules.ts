import { z } from "zod";
import { Id, Timestamp } from "./primitives.ts";
import { contracts } from "./registry.ts";

export const ruleLimits = {
  words: 300,
  rules: 30,
} as const;

export const RuleWords = z.string().trim().min(1).max(ruleLimits.words).regex(/\S/);

export const OwnRule = z
  .strictObject({
    id: Id,
    words: RuleWords,
    created_at: Timestamp,
  })
  .register(contracts, { id: "OwnRule" });

export const OwnRuleList = z
  .strictObject({
    rules: z.array(OwnRule).max(ruleLimits.rules),
  })
  .register(contracts, { id: "OwnRuleList" });

export const OwnRuleAdd = z
  .strictObject({
    words: RuleWords,
  })
  .register(contracts, { id: "OwnRuleAdd" });

export type OwnRule = z.infer<typeof OwnRule>;
export type OwnRuleList = z.infer<typeof OwnRuleList>;
export type OwnRuleAdd = z.infer<typeof OwnRuleAdd>;
