import type { ChecklistStep } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { pipeLook } from "../src/renderer/src/pipe-look.ts";

const steps = (...states: ChecklistStep["state"][]): ChecklistStep[] => states.map((state, index) => ({ words: `Step ${index + 1}`, state }));

describe("the pipe that shows how far VENOM is", () => {
  it("fills to the middle of the step VENOM is on, lights the joints it passed and counts that step", () => {
    expect(pipeLook(steps("done", "now", "next", "next"), false)).toEqual({ fill: 0.375, lit: 1, at: 2 });
    expect(pipeLook(steps("done", "done", "done", "next"), false)).toEqual({ fill: 0.75, lit: 3, at: 4 });
  });

  it("never looks finished before the job is done, and is full with every joint lit once it is", () => {
    expect(pipeLook(steps("done", "done", "done", "done"), false).fill).toBe(0.96);
    expect(pipeLook(steps("done", "done", "now", "next"), true)).toEqual({ fill: 1, lit: 4, at: null });
  });

  it("shows a little green at the start before VENOM has planned any steps", () => {
    expect(pipeLook([], false)).toEqual({ fill: 0.06, lit: 0, at: null });
    expect(pipeLook(steps("next", "next"), false)).toEqual({ fill: 0.06, lit: 0, at: 1 });
  });
});
