import type { Observation, ScreenMove } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { handsOff, ownWindowWords } from "../src/index.ts";

type Seen = Pick<Observation, "app" | "open">;

const open = [{ number: 2, app: "electron", title: "VENOM", tabs: [], profile: null }, { number: 3, app: "code", title: "venom - Visual Studio Code", tabs: [], profile: null }, { number: 4, app: "chrome", title: "Claude", tabs: [], profile: null }];
const inApp = (app: string): Seen => ({ app, open });

const click: ScreenMove = { name: "click", mark: 4, point: null, double: false };
const typing: ScreenMove = { name: "type", text: "netstat -ano", mark: null, enter: true };
const pressA: ScreenMove = { name: "key", key: "ctrl+a" };
const drawing: ScreenMove = { name: "draw", path: [{ x: 1, y: 1 }, { x: 9, y: 9 }], button: "left", hold: [] };
const undo: ScreenMove = { name: "shortcut", keys: "ctrl+z", times: 1 };
const sealing: ScreenMove = { name: "secret", mark: 2, kind: "password", digits: null, asking: "Teams wants your password" };
const bringing = (window: number): ScreenMove => ({ name: "open", app: "Window", open: null, profile: null, window });

describe("VENOM uses every app on the computer and keeps its hands off only its own window", () => {
  it("clicks, types and presses keys in terminals, code editors, AI chats and every other app without asking", () => {
    for (const app of ["cmd", "WindowsTerminal", "powershell", "code", "cursor", "claude", "chrome", "notepad", "excel"]) {
      for (const move of [click, typing, pressA]) {
        expect(handsOff(move, inApp(app))).toBeNull();
      }
    }
    expect(handsOff(bringing(3), inApp("chrome"))).toBeNull();
    expect(handsOff(bringing(4), inApp("code"))).toBeNull();
    expect(handsOff({ name: "open", app: "PowerShell", open: null, profile: null, window: null }, inApp("chrome"))).toBeNull();
  });

  it("never clicks, types, presses keys in or brings forward VENOM's own window", () => {
    for (const app of ["electron", "venom", "VENOM.exe"]) {
      for (const move of [click, typing, pressA, sealing, drawing, undo]) {
        expect(handsOff(move, inApp(app))).toBe(ownWindowWords);
      }
    }
    expect(handsOff(bringing(2), inApp("chrome"))).toBe(ownWindowWords);
  });

  it("lets it scroll, wait, read, run a command and leave its own window with win, win+d or alt+tab", () => {
    for (const move of [
      { name: "scroll", direction: "down", steps: 3, mark: null },
      { name: "pause", seconds: 2 },
      { name: "read", file: "notes.txt" },
      { name: "run", command: "Get-Date" },
      { name: "key", key: "win" },
      { name: "key", key: "win+d" },
      { name: "key", key: "alt+tab" },
    ] satisfies ScreenMove[]) {
      expect(handsOff(move, inApp("electron"))).toBeNull();
    }
  });
});
