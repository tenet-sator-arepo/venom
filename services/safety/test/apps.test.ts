import type { AllowedApp, Observation, ScreenMove } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { handsOff, handsOffWords } from "../src/index.ts";

type Seen = Pick<Observation, "app" | "window" | "open">;

const inCode: Seen = { app: "code", window: "venom - Visual Studio Code", open: [{ number: 4, app: "code", title: "venom - Visual Studio Code", tabs: [] }, { number: 1, app: "chrome", title: "OpenRouter - Google Chrome", tabs: [] }, { number: 3, app: "claude", title: "Claude", tabs: [] }] };
const inChrome: Seen = { ...inCode, app: "chrome", window: "OpenRouter - Google Chrome" };
const inBrowser = (app: string, window: string): Seen => ({ ...inCode, app, window });

const click: ScreenMove = { name: "click", mark: 4, point: null, double: false };
const typing: ScreenMove = { name: "type", text: "run the tests", mark: null, enter: true };
const pressA: ScreenMove = { name: "key", key: "ctrl+a" };
const none = new Set<AllowedApp>();
const allowing = (...kinds: AllowedApp[]) => new Set<AllowedApp>(kinds);

describe("VENOM keeps its hands off code editors, terminals and AI chat apps", () => {
  it("refuses clicking, typing and pressing keys in VS Code when she did not allow it", () => {
    for (const move of [click, typing, pressA, { name: "key", key: "enter" } satisfies ScreenMove]) {
      expect(handsOff(move, inCode, none)).toBe(handsOffWords("VS Code"));
    }
  });

  it("allows the same moves once the understanding heard her allow that kind of app, in any words, and only that kind", () => {
    expect(handsOff(typing, inCode, allowing("code_editor"))).toBeNull();
    expect(handsOff(typing, { ...inCode, app: "WindowsTerminal" }, allowing("terminal"))).toBeNull();
    expect(handsOff(typing, { ...inCode, app: "cmd" }, allowing("terminal"))).toBeNull();
    expect(handsOff(typing, { ...inCode, app: "claude" }, allowing("ai_chat"))).toBeNull();
    expect(handsOff(typing, { ...inCode, app: "cmd" }, allowing("code_editor", "ai_chat"))).toBe(handsOffWords("the terminal"));
  });

  it("lets it scroll, wait and leave the guarded app with win, win+d or alt+tab", () => {
    for (const move of [
      { name: "scroll", direction: "down", steps: 3, mark: null },
      { name: "pause", seconds: 2 },
      { name: "key", key: "win" },
      { name: "key", key: "win+d" },
      { name: "key", key: "alt+tab" },
    ] satisfies ScreenMove[]) {
      expect(handsOff(move, inCode, none)).toBeNull();
    }
  });

  it("refuses bringing a guarded window forward or opening a guarded app, but not other apps", () => {
    const open = (app: string, window: number | null = null): ScreenMove => ({ name: "open", app, open: null, profile: null, window });
    expect(handsOff(open("Claude", 3), inChrome, none)).toBe(handsOffWords("Claude"));
    expect(handsOff(open("chat", 3), inChrome, none)).toBe(handsOffWords("Claude"));
    expect(handsOff(open("Visual Studio Code"), inChrome, none)).toBe(handsOffWords("VS Code"));
    expect(handsOff(open("PowerShell"), inChrome, none)).toBe(handsOffWords("the terminal"));
    expect(handsOff(open("Chrome", 1), inCode, none)).toBeNull();
    expect(handsOff(open("Chrome", 4), inChrome, none)).toBe(handsOffWords("VS Code"));
    expect(handsOff(open("Notepad"), inCode, none)).toBeNull();
  });

  it("knows an AI chat open as a web page or an installed web app in any browser, from its window title", () => {
    expect(handsOff(click, inBrowser("chrome", "Claude"), none)).toBe(handsOffWords("Claude"));
    expect(handsOff(typing, inBrowser("chrome", "Public IP question - Claude - Google Chrome"), none)).toBe(handsOffWords("Claude"));
    expect(handsOff(typing, inBrowser("msedge", "ChatGPT and 2 more pages - Microsoft​ Edge"), none)).toBe(handsOffWords("ChatGPT"));
    expect(handsOff(pressA, inBrowser("brave", "Google Gemini - Brave"), none)).toBe(handsOffWords("Gemini"));
    expect(handsOff(typing, inBrowser("chrome", "Claude"), allowing("ai_chat"))).toBeNull();
    const pwa: Seen = { ...inCode, open: [{ number: 6, app: "chrome", title: "Claude", tabs: [] }] };
    expect(handsOff({ name: "open", app: "Chrome", open: null, profile: null, window: 6 }, pwa, none)).toBe(handsOffWords("Claude"));
  });

  it("still works on pages that only mention an AI chat, and on that title outside a browser", () => {
    expect(handsOff(typing, inBrowser("chrome", "claude - Google Search - Google Chrome"), none)).toBeNull();
    expect(handsOff(typing, inBrowser("chrome", "What is ChatGPT? | TechRadar - Google Chrome"), none)).toBeNull();
    expect(handsOff(typing, inBrowser("notepad", "Claude"), none)).toBeNull();
  });

  it("works freely in every other app and never unlocks VENOM itself", () => {
    expect(handsOff(typing, inChrome, none)).toBeNull();
    expect(handsOff(click, { ...inCode, app: "notepad" }, none)).toBeNull();
    expect(handsOff(click, { ...inCode, app: "electron" }, allowing("terminal", "code_editor", "ai_chat"))).toBe(handsOffWords("VENOM itself"));
  });
});
