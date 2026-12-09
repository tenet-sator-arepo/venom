import type { ChecklistStep } from "@venom/contracts";

export interface PipeLook {
  readonly fill: number;
  readonly lit: number;
  readonly at: number | null;
}

export function pipeLook(steps: readonly ChecklistStep[], done: boolean): PipeLook {
  const total = steps.length;
  const lit = steps.filter((step) => step.state === "done").length;
  if (done) {
    return { fill: 1, lit: total, at: null };
  }
  if (total === 0) {
    return { fill: 0.06, lit: 0, at: null };
  }
  const now = steps.some((step) => step.state === "now") ? 0.5 : 0;
  return { fill: Math.min(Math.max((lit + now) / total, 0.06), 0.96), lit, at: Math.min(lit + 1, total) };
}
