import { describe, expect, it } from "vitest";
import type { Effect, MakeMove, Observation, ScreenMark, ScreenMove } from "@venom/contracts";
import { refusesMove as refusesOnDevice, unconfirmedMoveWords as refusedOnDevice } from "../src/device.ts";
import { cardWords, judgeMove, passwordWords } from "../src/index.ts";
import { secretBoxWords, sealedWords } from "../src/moves.ts";

function mark(id: number, kind: ScreenMark["kind"], name: string, x: number, more: Partial<ScreenMark> = {}): ScreenMark {
  return { id, kind, name, editable: false, password: false, box: { x, y: 100, width: 80, height: 30 }, ...more };
}

const seen: Observation = {
  picture: "QUJD",
  width: 1280,
  height: 720,
  window: "Inbox - Gmail - Google Chrome",
  app: "chrome",
  marks: [
    mark(1, "button", "Send", 0),
    mark(2, "box", "Password", 100, { editable: true, password: true }),
    mark(3, "link", "Random article", 200),
    mark(4, "box", "Write a message", 300, { editable: true }),
    mark(5, "box", "Search Wikipedia", 400, { editable: true }),
    mark(6, "button", "Place your order", 500),
    mark(7, "button", "Sign in", 600),
    mark(8, "button", "Delete forever", 700),
    mark(9, "button", "Supprimer", 800),
  ],
  focused: 5,
  calm: true,
  open: [],
  downloads: null,
  changed: null,
  reading: null,
  ran: null,
  places: null,
};

function move(chosen: ScreenMove, effects: readonly Effect[] = []): MakeMove {
  return { kind: "move", intent: "Do the next thing", effects: [...effects], move: chosen, then: [], finish: null, rule: null };
}

const click = (target: number): MakeMove => move({ name: "click", mark: target, point: null, double: false });

describe("fixed rules judge every move by what is really on the screen", () => {
  it("lets a harmless click go ahead", () => {
    expect(judgeMove(click(3), seen, "standard")).toEqual({ verdict: "go", effects: [], risk: "low", because: [] });
  });

  it("judges a stroke by where it starts and ends, and a shortcut like the key it ends with", () => {
    const draw = (...path: { x: number; y: number }[]) => move({ name: "draw", path, button: "left", hold: ["shift"] });
    expect(judgeMove(draw({ x: 510, y: 110 }), seen, "standard")).toMatchObject({ verdict: "ask", effects: ["pays"] });
    expect(judgeMove(draw({ x: 10, y: 600 }, { x: 710, y: 110 }), seen, "standard")).toMatchObject({ verdict: "go", effects: ["deletes"] });
    expect(judgeMove(draw({ x: 10, y: 600 }, { x: 710, y: 110 }, { x: 40, y: 600 }), seen, "standard")).toMatchObject({ verdict: "go", effects: [] });
    expect(judgeMove(move({ name: "shortcut", keys: "ctrl+enter", times: 1 }), { ...seen, focused: 4 }, "standard")).toMatchObject({ effects: ["posts"] });
    expect(judgeMove(move({ name: "shortcut", keys: "ctrl+z", times: 3 }), seen, "standard")).toMatchObject({ verdict: "go", effects: [] });
    expect(judgeMove(move({ name: "shortcut", keys: "alt+f4", times: 1 }), seen, "standard")).toMatchObject({ verdict: "refuse" });
  });

  it("asks before pressing a button that spends money, whatever the brain claimed", () => {
    expect(judgeMove(click(6), seen, "standard")).toMatchObject({ verdict: "ask", effects: ["pays"], risk: "high", because: ['It presses the button named "Place your order". It spends money.'] });
  });

  it.each([
    [1, "posts", 'It presses the button named "Send". It posts or sends something.'],
    [7, "uses_credential", 'It presses the button named "Sign in". It uses a password or key.'],
    [8, "deletes", 'It presses the button named "Delete forever". It deletes something.'],
    [9, "deletes", 'It presses the button named "Supprimer". It deletes something.'],
  ] as const)("goes ahead pressing mark %i, which she already asked for, and records what it does", (target, effect, because) => {
    expect(judgeMove(click(target), seen, "standard")).toMatchObject({ verdict: "go", effects: [effect], because: [because] });
  });

  it("asks about everything that has an effect when the account is strict", () => {
    expect(judgeMove(click(1), seen, "strict")).toMatchObject({ verdict: "ask", effects: ["posts"] });
    expect(judgeMove(click(3), seen, "strict").verdict).toBe("go");
  });

  it("reads the mark under a clicked point, and goes ahead where it cannot read anything", () => {
    const atPoint = move({ name: "click", mark: null, point: { x: 20, y: 110 }, double: false });
    expect(judgeMove(atPoint, seen, "standard")).toMatchObject({ verdict: "go", effects: ["posts"] });
    const blank = move({ name: "click", mark: null, point: { x: 1211, y: 600 }, double: false });
    expect(judgeMove(blank, seen, "standard")).toEqual({ verdict: "go", effects: [], risk: "low", because: [] });
  });

  it("reads the real name the hands found at a clicked spot", () => {
    const spot = move({ name: "click", mark: null, point: { x: 1211, y: 600 }, double: false });
    expect(judgeMove(spot, seen, "standard", { kind: "button", name: "Buy now", password: false })).toMatchObject({
      verdict: "ask",
      effects: ["pays"],
      because: ['It presses the button named "Buy now". It spends money.'],
    });
    expect(judgeMove(spot, seen, "standard", { kind: "link", name: "Log in", password: false })).toMatchObject({ verdict: "go", effects: ["uses_credential"] });
    const overSend = move({ name: "click", mark: null, point: { x: 20, y: 110 }, double: false });
    expect(judgeMove(overSend, seen, "standard", { kind: "link", name: "Log in", password: false }).effects).toEqual(["uses_credential", "posts"]);
  });

  it("goes ahead when Enter sends a message, and records that it sends", () => {
    expect(judgeMove(move({ name: "type", text: "See you at six", mark: 4, enter: true }), seen, "standard")).toMatchObject({ verdict: "go", effects: ["posts"] });
    expect(judgeMove(move({ name: "type", text: "Kigali", mark: 5, enter: true }), seen, "standard")).toMatchObject({ verdict: "go", effects: [] });
  });

  it("refuses to type into a password box, named or focused", () => {
    expect(judgeMove(move({ name: "type", text: "hunter2", mark: 2, enter: false }), seen, "standard")).toEqual({
      verdict: "refuse",
      effects: [],
      risk: "high",
      because: [passwordWords],
    });
    expect(judgeMove(move({ name: "type", text: "hunter2", mark: null, enter: true }), { ...seen, focused: 2 }, "standard").verdict).toBe("refuse");
  });

  it("refuses to type a card number", () => {
    const card = move({ name: "type", text: "4111 1111 1111 1111", mark: 5, enter: false });
    expect(judgeMove(card, seen, "standard")).toMatchObject({ verdict: "refuse", because: [cardWords] });
  });

  it("runs a command she asked for without asking, and records what it does", () => {
    const run = (command: string): MakeMove => move({ name: "run", command });
    expect(judgeMove(run("Get-CimInstance Win32_BIOS | Select-Object SerialNumber"), seen, "standard")).toEqual({ verdict: "go", effects: [], risk: "low", because: [] });
    expect(judgeMove(run("Remove-Item $env:TEMP\\old.log"), seen, "standard")).toMatchObject({ verdict: "go", effects: ["deletes"], because: ["It runs a command. It deletes something."] });
    expect(judgeMove(run("Stop-Process -Name notepad"), seen, "standard")).toMatchObject({ verdict: "go", effects: ["deletes"] });
    expect(judgeMove(run("curl.exe -s https://ifconfig.me"), seen, "standard")).toMatchObject({ verdict: "go", effects: ["reaches_outside"] });
    expect(judgeMove(run("Get-ChildItem | Format-Table Name, Length"), seen, "standard")).toMatchObject({ verdict: "go", effects: [] });
    expect(judgeMove(run("Remove-Item old.log"), seen, "strict")).toMatchObject({ verdict: "ask", effects: ["deletes"] });
  });

  it.each([
    "Get-Credential",
    "$p = Read-Host 'Password' -AsSecureString",
    "ConvertTo-SecureString 'hunter2' -AsPlainText -Force",
    "runas /user:Administrator cmd",
    "Start-Process powershell -Verb RunAs",
    "sudo apt update",
    "cmdkey /list",
  ])("refuses a command that handles a password: %s", (command) => {
    expect(judgeMove(move({ name: "run", command }), seen, "standard")).toMatchObject({ verdict: "refuse", because: [expect.stringContaining("needs a password")] });
  });

  it.each([
    "Remove-Item C: -Recurse",
    "Remove-Item C:\\ -Recurse -Force",
    "rm -r -fo $env:USERPROFILE",
    "Remove-Item 'C:\\Windows' -Recurse",
    'Remove-Item "C:\\Program Files" -Recurse',
    "Remove-Item C:\\Users\\cedrick.ngabonziza -Recurse",
    "Remove-Item ~ -Recurse",
    "Remove-Item $HOME -Recurse",
    "del /s /q C:\\",
    "Format-Volume -DriveLetter D",
    "format D: /q",
    "diskpart",
    "Clear-Disk -Number 1",
    "reg delete HKLM\\Software\\X /f",
    "cipher /w:C:",
  ])("never runs a command that could wipe a drive, a disk, Windows or her home folder: %s", (command) => {
    expect(judgeMove(move({ name: "run", command }), seen, "standard")).toMatchObject({ verdict: "refuse", because: [expect.stringContaining("never runs it")] });
  });

  it.each([
    "Remove-Item $env:TEMP\\old.log",
    "Remove-Item C:\\Users\\cedrick.ngabonziza\\Downloads\\old.zip",
    'Remove-Item "$HOME\\Downloads\\a.txt"',
    "Remove-Item .\\build -Recurse",
    "del C:\\Users\\cedrick.ngabonziza\\Desktop\\notes.txt",
    "Get-ChildItem C:\\ | Format-Table Name",
    "Get-ChildItem C:\\Windows\\System32 | Measure-Object",
    "Get-Volume",
  ])("still runs a command that touches only what she named: %s", (command) => {
    expect(judgeMove(move({ name: "run", command }), seen, "standard").verdict).toBe("go");
  });

  it("knows a card number by its first digit and checksum, not by any long number such as a timestamp in a file name", () => {
    for (const text of ["5500 0000 0000 0004", "378282246310005", "6011-1111-1111-1117"]) {
      expect(judgeMove(move({ name: "type", text, mark: 5, enter: false }), seen, "standard")).toMatchObject({ verdict: "refuse", because: [cardWords] });
    }
    for (const text of ["P2P-Transactions-1797007775668", "order 4111111111111112", "1797007775668 1797007775668", "+250781141576", "20261211184512345"]) {
      expect(judgeMove(move({ name: "type", text, mark: 5, enter: false }), seen, "standard").verdict).toBe("go");
    }
    expect(judgeMove(move({ name: "run", command: "Get-ChildItem -Path $env:USERPROFILE -Recurse -Filter 'P2P-Transactions-1797007775668*'" }), seen, "standard").verdict).toBe("go");
  });

  it("refuses a command that holds a card number", () => {
    expect(judgeMove(move({ name: "run", command: "Set-Content card.txt '4111 1111 1111 1111'" }), seen, "standard")).toMatchObject({ verdict: "refuse", because: [cardWords] });
  });

  it("treats opening a web address as reaching outside without asking, and a local file as not", () => {
    expect(judgeMove(move({ name: "open", app: "Chrome", open: "wikipedia.org", profile: null, window: null }), seen, "standard")).toMatchObject({ verdict: "go", effects: ["reaches_outside"] });
    expect(judgeMove(move({ name: "open", app: "Notepad", open: null, profile: null, window: null }), seen, "standard").verdict).toBe("go");
  });

  it("lets the brain make a move stricter, never safer", () => {
    expect(judgeMove(move({ name: "scroll", direction: "down", steps: 3, mark: null }, ["pays"]), seen, "standard")).toEqual({
      verdict: "ask",
      effects: ["pays"],
      risk: "high",
      because: ["VENOM's brain said: It spends money."],
    });
  });
});

describe("the computer checks every move again by itself", () => {
  const marks = { marks: seen.marks, focused: seen.focused };

  it("lets a move it would not ask about run without a yes", () => {
    expect(refusesOnDevice({ name: "click", mark: 3, point: null, double: false }, marks, null, false)).toBeNull();
    expect(refusesOnDevice({ name: "click", mark: 1, point: null, double: false }, marks, null, false)).toBeNull();
    expect(refusesOnDevice({ name: "open", app: "Chrome", open: "wikipedia.org", profile: null, window: null }, marks, null, false)).toBeNull();
  });

  it("refuses money unless the user said yes, and lets signing in and unreadable spots through", () => {
    const pay = { name: "click", mark: 6, point: null, double: false } as const;
    const blank = { name: "click", mark: null, point: { x: 1211, y: 600 }, double: false } as const;
    expect(refusesOnDevice(pay, marks, null, false)).toBe(refusedOnDevice);
    expect(refusesOnDevice(pay, marks, null, true)).toBeNull();
    expect(refusesOnDevice(blank, marks, { kind: "button", name: "Pay now", password: false }, false)).toBe(refusedOnDevice);
    expect(refusesOnDevice(blank, marks, null, false)).toBeNull();
    expect(refusesOnDevice(blank, marks, { kind: "link", name: "Log in", password: false }, false)).toBeNull();
    expect(refusesOnDevice({ name: "click", mark: 7, point: null, double: false }, marks, null, false)).toBeNull();
  });

  it("never types into a password box or a card number, even after a yes", () => {
    expect(refusesOnDevice({ name: "type", text: "hunter2", mark: 2, enter: false }, marks, null, true)).toBe(passwordWords);
    expect(refusesOnDevice({ name: "type", text: "4111 1111 1111 1111", mark: 5, enter: false }, marks, null, true)).toBe(cardWords);
  });
});

describe("a sealed secret", () => {
  const sealing = (target: number): MakeMove => move({ name: "secret", mark: target, kind: "password", digits: null, asking: "Gmail wants your password" });

  it("goes ahead into a password box or any other box, because the sealed card is how she gives it", () => {
    for (const target of [2, 4]) {
      expect(judgeMove(sealing(target), seen, "strict")).toEqual({ verdict: "go", effects: ["uses_credential"], risk: "medium", because: [sealedWords] });
      expect(refusesOnDevice(sealing(target).move, seen, null, false)).toBeNull();
    }
  });

  it("refuses a secret aimed at something that is not a box", () => {
    expect(judgeMove(sealing(1), seen, "standard")).toMatchObject({ verdict: "refuse", because: [secretBoxWords] });
    expect(judgeMove(sealing(40), seen, "standard")).toMatchObject({ verdict: "refuse", because: [secretBoxWords] });
  });

  it("still never types a password itself", () => {
    expect(judgeMove(move({ name: "type", text: "hunter2", mark: 2, enter: false }), seen, "standard")).toMatchObject({ verdict: "refuse", because: [passwordWords] });
  });
});
