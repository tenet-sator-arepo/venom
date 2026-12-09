import type { Observation, ScreenMove } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { handsOff, handsOffWords } from "../src/index.ts";

type Seen = Pick<Observation, "app" | "open">;

const inCode: Seen = { app: "code", open: [{ number: 4, app: "code", title: "venom - Visual Studio Code", tabs: [] }, { number: 1, app: "chrome", title: "OpenRouter - Google Chrome", tabs: [] }, { number: 3, app: "claude", title: "Claude", tabs: [] }] };
const inChrome: Seen = { ...inCode, app: "chrome" };

const click: ScreenMove = { name: "click", mark: 4, point: null, double: false };
const typing: ScreenMove = { name: "type", text: "run the tests", mark: null, enter: true };
const pressA: ScreenMove = { name: "key", key: "ctrl+a" };
const looseGoal = "okay now you can finish the task of the ai models";

describe("VENOM keeps its hands off code editors, terminals and AI chat apps", () => {
  it("refuses clicking, typing and pressing keys in VS Code when her words do not name it", () => {
    for (const move of [click, typing, pressA, { name: "key", key: "enter" } satisfies ScreenMove]) {
      expect(handsOff(move, inCode, [looseGoal])).toBe(handsOffWords("VS Code"));
    }
  });

  it("allows the same moves once she names the app, in the goal or while it works", () => {
    expect(handsOff(typing, inCode, ["in VS Code, open the terminal and run the tests"])).toBeNull();
    expect(handsOff(typing, inCode, [looseGoal, "use vscode for this"])).toBeNull();
    expect(handsOff(typing, { ...inCode, app: "WindowsTerminal" }, ["run pnpm check in the terminal"])).toBeNull();
    expect(handsOff(typing, { ...inCode, app: "claude" }, ["ask Claude what a mutex is"])).toBeNull();
  });

  it("lets it scroll, wait and leave the guarded app with win, win+d or alt+tab", () => {
    for (const move of [
      { name: "scroll", direction: "down", steps: 3, mark: null },
      { name: "pause", seconds: 2 },
      { name: "key", key: "win" },
      { name: "key", key: "win+d" },
      { name: "key", key: "alt+tab" },
    ] satisfies ScreenMove[]) {
      expect(handsOff(move, inCode, [looseGoal])).toBeNull();
    }
  });

  it("refuses bringing a guarded window forward or opening a guarded app, but not other apps", () => {
    const open = (app: string, window: number | null = null): ScreenMove => ({ name: "open", app, open: null, profile: null, window });
    expect(handsOff(open("Claude", 3), inChrome, [looseGoal])).toBe(handsOffWords("the Claude app"));
    expect(handsOff(open("chat", 3), inChrome, [looseGoal])).toBe(handsOffWords("the Claude app"));
    expect(handsOff(open("Visual Studio Code"), inChrome, [looseGoal])).toBe(handsOffWords("VS Code"));
    expect(handsOff(open("PowerShell"), inChrome, [looseGoal])).toBe(handsOffWords("the terminal"));
    expect(handsOff(open("Chrome", 1), inCode, [looseGoal])).toBeNull();
    expect(handsOff(open("Chrome", 4), inChrome, [looseGoal])).toBe(handsOffWords("VS Code"));
    expect(handsOff(open("Notepad"), inCode, [looseGoal])).toBeNull();
  });

  it("works freely in every other app and never unlocks VENOM itself", () => {
    expect(handsOff(typing, inChrome, [looseGoal])).toBeNull();
    expect(handsOff(click, { ...inCode, app: "notepad" }, [looseGoal])).toBeNull();
    expect(handsOff(click, { ...inCode, app: "electron" }, ["click the send button in venom"])).toBe(handsOffWords("VENOM itself"));
  });

  it("does not take an ordinary word for an app's name", () => {
    expect(handsOff(click, { ...inCode, app: "cursor" }, ["move the cursor to the top"])).toBe(handsOffWords("Cursor"));
    expect(handsOff(click, { ...inCode, app: "code" }, ["type the code from my email"])).toBe(handsOffWords("VS Code"));
  });
});
