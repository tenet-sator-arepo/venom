import { Observation, type ScreenMark } from "@venom/contracts";
import type { ReplayStep } from "@venom/db";
import { describe, expect, it } from "vitest";
import { focusOnly, knownMove, placeOf, replayed, targetOf } from "../src/replay.ts";

function mark(id: number, name: string, kind: ScreenMark["kind"] = "button", password = false): ScreenMark {
  return { id, kind, name, editable: kind === "box", password, box: { x: id * 10, y: 10, width: 8, height: 8 } };
}

function screen(marks: readonly ScreenMark[], window = "Calculator"): Observation {
  return Observation.parse({ picture: "AAAA", width: 100, height: 60, window, app: "Calculator", marks, focused: null });
}

function step(move: ReplayStep["move"], target: ReplayStep["target"], note: string | null = null): ReplayStep {
  return { number: 1, said: "Press the button.", note, move, effects: [], target };
}

const plus = { kind: "button" as const, name: "Plus", window: "Calculator" };

describe("replay: known steps are made exactly, without thinking", () => {
  it("records which button a move touched, by name and window", () => {
    const seen = screen([mark(1, "Seven"), mark(2, "Plus")]);
    expect(targetOf({ name: "click", mark: 2, point: null, double: false }, seen)).toEqual(plus);
    expect(targetOf({ name: "key", key: "enter" }, seen)).toEqual({ kind: null, name: null, window: "Calculator" });
    expect(targetOf({ name: "open", app: "Calculator", open: null, profile: null, window: null }, seen)).toBeNull();
  });

  it("finds the same button again even when its mark number moved", () => {
    const seen = screen([mark(1, "Memory"), mark(2, "Seven"), mark(3, "Plus")]);
    expect(replayed(step({ name: "click", mark: 2, point: null, double: false }, plus), seen)).toEqual({ name: "click", mark: 3, point: null, double: false });
  });

  it("hands over to thinking when the button is missing, doubled, in another window, or only a point", () => {
    const click = { name: "click" as const, mark: 2, point: null, double: false };
    expect(replayed(step(click, plus), screen([mark(1, "Seven")]))).toBeNull();
    expect(replayed(step(click, plus), screen([mark(1, "Plus"), mark(2, "Plus")]))).toBeNull();
    expect(replayed(step(click, plus), screen([mark(1, "Plus")], "Notepad"))).toBeNull();
    expect(replayed(step(click, { ...plus, kind: "link" }), screen([mark(1, "Plus")]))).toBeNull();
    expect(replayed(step({ name: "click", mark: null, point: { x: 4, y: 4 }, double: false }, plus), screen([mark(1, "Plus")]))).toBeNull();
    expect(replayed(step(click, null), screen([mark(1, "Plus")]))).toBeNull();
  });

  it("presses keys and types only in the same window, and never types into a password box", () => {
    const enter = { name: "key" as const, key: "enter" as const };
    const here = { kind: null, name: null, window: "Calculator" };
    expect(replayed(step(enter, here), screen([]))).toEqual(enter);
    expect(replayed(step(enter, here), screen([], "Mail"))).toBeNull();
    expect(replayed(step(enter, null), screen([]))).toBeNull();
    const typing = { name: "type" as const, text: "hello", mark: 1, enter: false };
    const box = { kind: "box" as const, name: "Search", window: "Calculator" };
    expect(replayed(step(typing, box), screen([mark(1, "Other"), mark(2, "Search", "box")]))).toEqual({ ...typing, mark: 2 });
    expect(replayed(step(typing, box), screen([mark(1, "Search", "box", true)]))).toBeNull();
  });

  it("skips a click on a nameless spot that only gave the window focus before typing in it", () => {
    const here = { kind: null, name: null, window: "Calculator" };
    const focus = step({ name: "click", mark: null, point: { x: 40, y: 20 }, double: false }, here);
    const typing = step({ name: "type", text: "1+2=", mark: null, enter: false }, here);
    expect(focusOnly(focus, typing, screen([]))).toBe(true);
    expect(focusOnly(focus, step({ name: "key", key: "enter" }, here), screen([]))).toBe(true);
    expect(focusOnly(focus, typing, screen([], "Notepad"))).toBe(false);
    expect(focusOnly(focus, undefined, screen([]))).toBe(false);
    expect(focusOnly(focus, step({ name: "type", text: "hi", mark: 2, enter: false }, here), screen([]))).toBe(false);
    expect(focusOnly(focus, step({ name: "type", text: "1+2=", mark: null, enter: false }, here, "Type slowly."), screen([]))).toBe(false);
    expect(focusOnly(step({ name: "click", mark: null, point: { x: 40, y: 20 }, double: true }, here), typing, screen([]))).toBe(false);
    expect(focusOnly(step({ name: "click", mark: 3, point: null, double: false }, here), typing, screen([]))).toBe(false);
  });

  it("leaves a step with a note to thinking, and keeps the step's own words", () => {
    const open = { name: "open" as const, app: "Calculator", open: null, profile: null, window: null };
    expect(knownMove(step(open, null, "Use the scientific mode."), screen([]))).toBeNull();
    expect(knownMove(step(open, null), screen([]))).toEqual({ kind: "move", intent: "Press the button.", effects: [], move: open, then: [], finish: null, rule: null });
    expect(knownMove(step({ ...open, window: 2 }, null), screen([]))).toBeNull();
  });
});

describe("replay finds its place in a remembered way", () => {
  const github = "GitHub - Google Chrome";
  const open = step({ name: "open", app: "Google Chrome", open: "github.com", profile: "slasher", window: null }, null);
  const signIn = step({ name: "click", mark: 4, point: null, double: false }, { kind: "link", name: "Sign in", window: github });
  const google = step({ name: "click", mark: 6, point: null, double: false }, { kind: "button", name: "Continue with Google", window: "Sign in to GitHub - Google Chrome" });
  const settle = step({ name: "pause", seconds: 2 }, null);
  const repo = step({ name: "click", mark: 9, point: null, double: false }, { kind: "link", name: "Slasher-42/investment_ready", window: github });
  const way = [open, signIn, google, settle, repo];
  const dashboard = screen([mark(1, "Dashboard", "link"), mark(2, "Slasher-42/investment_ready", "link")], github);

  it("skips the steps that are already done, like signing in, and goes to the step the screen shows", () => {
    expect(placeOf(way, 1, dashboard, true)).toEqual({ at: 4, move: { kind: "move", intent: "Press the button.", effects: [], move: { name: "click", mark: 2, point: null, double: false }, then: [], finish: null, rule: null } });
  });

  it("makes the next step as before when it fits, even one with no button to find", () => {
    expect(placeOf(way, 0, screen([]), true)?.at).toBe(0);
    expect(placeOf(way, 3, screen([]), true)?.at).toBe(3);
  });

  it("never jumps to an app, a wait or a key out of order, and after its own thinking only to a named button", () => {
    expect(placeOf(way, 0, screen([]), false)).toBeNull();
    expect(placeOf([open, settle], 0, screen([]), true)?.at).toBe(0);
    expect(placeOf([signIn, settle], 0, screen([]), true)).toBeNull();
    expect(placeOf(way, 3, dashboard, false)?.at).toBe(4);
  });

  it("stops at a step she wrote a note on, and does not look further than six steps ahead", () => {
    const noted = step({ name: "click", mark: 3, point: null, double: false }, { kind: "button", name: "Fork", window: github }, "Never fork it.");
    expect(placeOf([signIn, noted, repo], 0, dashboard, true)).toBeNull();
    const far = [signIn, signIn, signIn, signIn, signIn, signIn, repo];
    expect(placeOf(far, 0, dashboard, true)).toBeNull();
    expect(placeOf(far, 1, dashboard, true)?.at).toBe(6);
  });
});
