import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MoveChoice, NextMove, Observation, ScreenClick, ScreenKey, ScreenMove, screenKeys, screenLimits } from "../src/index.ts";

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "valid", name), "utf8")) as T;
}

const seen = fixture<Observation>("Observation.json");

describe("a look at the screen", () => {
  it("numbers its marks 1, 2, 3 in order", () => {
    expect(Observation.safeParse(seen).success).toBe(true);
    const shuffled = { ...seen, marks: [...seen.marks].reverse() };
    expect(Observation.safeParse(shuffled).error?.issues.map((issue) => issue.path.join("."))).toEqual(["marks"]);
  });

  it("names a focused mark that exists", () => {
    expect(Observation.safeParse({ ...seen, focused: seen.marks.length }).success).toBe(true);
    expect(Observation.safeParse({ ...seen, focused: seen.marks.length + 1 }).success).toBe(false);
    expect(Observation.safeParse({ ...seen, marks: [], focused: null }).success).toBe(true);
  });

  it(`keeps the picture under ${screenLimits.pictureCharacters} characters of base64`, () => {
    expect(Observation.safeParse({ ...seen, picture: "A".repeat(screenLimits.pictureCharacters + 4) }).success).toBe(false);
    expect(Observation.safeParse({ ...seen, picture: "not base64!" }).success).toBe(false);
  });
});

describe("a move", () => {
  it("clicks exactly one of a mark or a point", () => {
    expect(ScreenClick.safeParse({ name: "click", mark: 2, point: null, double: false }).success).toBe(true);
    expect(ScreenClick.safeParse({ name: "click", mark: null, point: { x: 10, y: 20 }, double: true }).success).toBe(true);
    expect(ScreenClick.safeParse({ name: "click", mark: 2, point: { x: 10, y: 20 }, double: false }).success).toBe(false);
    expect(ScreenClick.safeParse({ name: "click", mark: null, point: null, double: false }).success).toBe(false);
  });

  it("checks a click inside a chosen move too", () => {
    const choice = { kind: "move", intent: "Click somewhere", effects: [], move: { name: "click", mark: null, point: null, double: false } };
    expect(MoveChoice.safeParse(choice).success).toBe(false);
  });

  it("pauses up to ten seconds, or up to a minute only while it waits for a download", () => {
    expect(ScreenMove.safeParse({ name: "pause", seconds: 10 }).data).toEqual({ name: "pause", seconds: 10 });
    expect(ScreenMove.safeParse({ name: "pause", seconds: 30 }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "pause", seconds: 60, download: true }).success).toBe(true);
    expect(ScreenMove.safeParse({ name: "pause", seconds: 61, download: true }).success).toBe(false);
  });

  it("comes only from the fixed menu", () => {
    const named = ScreenMove.options.map((option) => option.shape.name.value).sort();
    expect(named).toEqual(["click", "draw", "key", "open", "pause", "read", "run", "scroll", "secret", "shortcut", "type"]);
    expect(ScreenMove.safeParse({ name: "run", command: "Get-CimInstance Win32_BIOS" }).success).toBe(true);
    expect(ScreenMove.safeParse({ name: "run", command: " " }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "run", command: "x".repeat(6001) }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "run", command: "x".repeat(6000) }).success).toBe(true);
    expect(ScreenMove.safeParse({ name: "run", command: "Get-Date", admin: true }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "read", file: "Participants_BIC" }).success).toBe(true);
    expect(ScreenMove.safeParse({ name: "read", file: " " }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "read", file: "notes.txt", text: "write this" }).success).toBe(false);
    expect(ScreenMove.parse({ name: "secret", mark: 3, kind: "code", asking: "GitHub wants the 6-digit code from your phone" })).toEqual({ name: "secret", mark: 3, kind: "code", digits: null, asking: "GitHub wants the 6-digit code from your phone" });
    expect(ScreenMove.safeParse({ name: "secret", mark: null, kind: "password", digits: null, asking: "Teams wants your password" }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "secret", mark: 3, kind: "password", digits: null, asking: "Teams wants your password", text: "hunter2" }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "secret", mark: 3, kind: "card", digits: null, asking: "Pay now" }).success).toBe(false);
    expect([...ScreenKey.options]).toEqual([...screenKeys]);
    expect(ScreenKey.safeParse("alt+f4").success).toBe(false);
  });

  it("draws through points, opens menus and presses any shortcut, but never a plain click or a Windows key", () => {
    expect(ScreenMove.parse({ name: "draw", path: [{ x: 1, y: 2 }, { x: 30, y: 40 }] })).toEqual({ name: "draw", path: [{ x: 1, y: 2 }, { x: 30, y: 40 }], button: "left", hold: [] });
    expect(ScreenMove.safeParse({ name: "draw", path: [{ x: 1, y: 2 }], button: "right" }).success).toBe(true);
    expect(ScreenMove.safeParse({ name: "draw", path: [{ x: 1, y: 2 }] }).success).toBe(false);
    expect(ScreenMove.safeParse({ name: "draw", path: Array.from({ length: 41 }, () => ({ x: 1, y: 2 })) }).success).toBe(false);
    for (const keys of ["b", "ctrl+z", "ctrl+alt+shift+f12", "shift+f10", "ctrl+bracket_left"]) {
      expect(ScreenMove.safeParse({ name: "shortcut", keys }).success, keys).toBe(true);
    }
    for (const keys of ["win+r", "shift+ctrl+a", "ctrl+", "hello", "f13", "B", "ctrl+z\n"]) {
      expect(ScreenMove.safeParse({ name: "shortcut", keys }).success, keys).toBe(false);
    }
  });

  it("is chosen with what the screen shows", () => {
    expect(NextMove.safeParse(fixture("NextMove.json")).success).toBe(true);
    expect(NextMove.safeParse({ ...fixture<NextMove>("NextMove.json"), seen: " " }).success).toBe(false);
  });

  it("ends a goal with a short headline when the brain writes one, and with none when it does not", () => {
    expect(MoveChoice.parse({ kind: "done", answer: "I downloaded it.", brief: "Node.js installer is in Downloads" })).toEqual({ kind: "done", answer: "I downloaded it.", brief: "Node.js installer is in Downloads" });
    expect(MoveChoice.parse({ kind: "cannot", reason: "The page did not load." })).toEqual({ kind: "cannot", reason: "The page did not load.", brief: null });
    expect(MoveChoice.safeParse({ kind: "done", answer: "I downloaded it.", brief: "x".repeat(screenLimits.brief + 1) }).success).toBe(false);
  });
});
