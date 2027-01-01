import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { RemoteSpot } from "@venom/contracts";
import { HandHelper, type HandHello, type HandResult } from "../src/main/hand-helper.ts";

type Verdict = "passed" | "failed" | "skipped";

interface Check {
  readonly name: string;
  readonly run: () => Promise<Verdict>;
}

const task = "hands-check";
const stopTask = "hands-check-stop";
const closedWindow = 2_147_483_646;
let stirs = 0;

const helper = new HandHelper({
  stirred: () => {
    stirs += 1;
  },
  script: fileURLToPath(new URL("../hands/venom-hands.ps1", import.meta.url)),
  log: (line) => console.log(`      helper said: ${line}`),
});

const Observed = z.object({
  picture: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  window: z.string(),
  app: z.string(),
  marks: z.array(z.object({ id: z.number().int(), name: z.string(), editable: z.boolean() })),
  focused: z.number().int().nullable(),
  greyed: z.array(z.string()).default([]),
  open: z.array(z.object({ app: z.string(), title: z.string() })).default([]),
});

let hello: HandHello | null = null;
let notepad: number | null = null;
let chrome: number | null = null;
let calculator: number | null = null;
let chromeProfiles: readonly string[] = [];

const changingPage = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><title>VENOM changing page</title></head>',
  '<body style="font-family: sans-serif; padding: 48px">',
  '<button id="changing" style="width: 420px; height: 160px; font-size: 28px; background: #2563eb; color: white">Changing button</button>',
  "<script>setTimeout(() => { const button = document.getElementById('changing'); button.style.background = '#f59e0b'; button.textContent = 'It changed'; }, 15000);</script>",
  "</body></html>",
].join("\n");

const drawingPage = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><title>VENOM drawing page</title></head>',
  '<body style="margin: 0; font-family: sans-serif">',
  '<div id="sheet" style="height: 900px; background: #eef; touch-action: none">Drawing sheet</div>',
  "<script>",
  "const seen = { moves: 0, shift: false, ends: 0, menu: 0, keys: 0 };",
  "const sheet = document.getElementById('sheet');",
  "const tell = () => { document.title = `moves ${seen.moves > 9 ? 'many' : seen.moves} shift ${seen.shift} ends ${seen.ends} menu ${seen.menu} keys ${seen.keys}`; };",
  "sheet.addEventListener('pointermove', (event) => { if (event.buttons === 1) { seen.moves += 1; seen.shift ||= event.shiftKey; } });",
  "sheet.addEventListener('pointerup', (event) => { if (event.button === 0) { seen.ends += 1; tell(); } });",
  "sheet.addEventListener('contextmenu', (event) => { event.preventDefault(); seen.menu += 1; tell(); });",
  "addEventListener('keydown', (event) => { if (event.ctrlKey && event.shiftKey && event.code === 'KeyE') { event.preventDefault(); seen.keys += 1; tell(); } });",
  "</script></body></html>",
].join("\n");

const restlessPage = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><title>VENOM restless page</title></head>',
  '<body style="margin: 0; background: #111827">',
  '<div id="wave" style="height: 260px"></div>',
  "<button onclick=\"document.title = 'Studio is open'\" style=\"display: block; margin: 0 auto; width: 220px; height: 50px\">Open studio</button>",
  "<button disabled>Save the song</button>",
  "<script>let on = 0; setInterval(() => { on = (on + 1) % 7; document.getElementById('wave').style.background = `hsl(${on * 51} 90% ${20 + on * 10}%)`; }, 170);</script>",
  "</body></html>",
].join("\n");

const canvasPage = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><title>VENOM music sheet</title></head>',
  '<body style="margin: 0; background: #1f2937">',
  '<canvas id="notes" style="display: block"></canvas>',
  "<script>",
  "const notes = document.getElementById('notes');",
  "notes.width = innerWidth; notes.height = innerHeight;",
  "notes.addEventListener('pointerdown', (event) => { const pen = notes.getContext('2d'); pen.fillStyle = '#f472b6'; pen.fillRect(event.clientX - 20, event.clientY - 7, 40, 14); });",
  "</script></body></html>",
].join("\n");

function profilesOf(result: HandResult): readonly string[] {
  const value = result.data["profiles"];
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === "string" && name.length > 0) : [];
}

function powershell(command: string): string {
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { encoding: "utf8" }).trim();
}

const page = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><title>VENOM hands check</title></head>',
  '<body style="font-family: sans-serif; padding: 48px">',
  "<h1>VENOM hands check</h1>",
  "<button onclick=\"document.title = 'Hello from VENOM'; this.textContent = 'Hello received'\">Say hello</button>",
  '<div style="position: relative; margin-top: 24px"><button>Say hello</button><div style="position: absolute; inset: 0; background: white"></div></div>',
  '<p><input aria-label="Name box" value="old name" style="font-size: 18px; padding: 6px"></p>',
  '<p><input aria-label="Speed box" value="120" oninput="this.value = Math.min(240, Math.max(40, Number(this.value) || 40))" style="font-size: 18px; padding: 6px"></p>',
  "</body></html>",
].join("\n");

const sandboxScript = [
  '"Hello from the sandbox"',
  'Set-Content -Path allowed.txt -Value "VENOM can write here"',
  '"Wrote allowed.txt in the work folder"',
  '1..3 | ForEach-Object { "Counting $_"; Start-Sleep -Seconds 1 }',
  '$desktop = [Environment]::GetFolderPath("Desktop")',
  'try {',
  '  Set-Content -Path (Join-Path $desktop "venom-should-not-exist.txt") -Value "x" -ErrorAction Stop',
  '  "WROTE OUTSIDE"',
  '} catch {',
  '  "Windows refused the write outside: $($_.Exception.Message)"',
  '}',
].join("\r\n");

const tickScript = '1..60 | ForEach-Object { Add-Content -Path ticks.txt -Value "tick $_"; "tick $_"; Start-Sleep -Seconds 1 }';

function work(...parts: string[]): string {
  if (hello === null) {
    throw new Error("The hands are not started.");
  }
  return join(hello.work, ...parts);
}

function say(result: HandResult): void {
  console.log(`      ${result.stopped ? "stopped" : result.ok ? "ok" : "not ok"}: ${result.detail}`);
}

function spentOn(result: HandResult): string {
  const spent = Object.entries((result.data["spent"] ?? {}) as Record<string, number>);
  return spent.map(([part, until], index) => `${part} ${until - (spent[index - 1]?.[1] ?? 0)} ms`).join(", ");
}

function windowOf(result: HandResult): number | null {
  const value = result.data["window"];
  return typeof value === "number" ? value : null;
}

function live(start: number): (text: string) => void {
  return (text) => {
    for (const line of text.split(/\r?\n/).filter((part) => part.trim().length > 0)) {
      console.log(`      ${((performance.now() - start) / 1000).toFixed(1).padStart(5)}s | ${line}`);
    }
  };
}

async function countTicks(): Promise<number> {
  try {
    return (await readFile(work(stopTask, "ticks.txt"), "utf8")).split(/\r?\n/).filter(Boolean).length;
  } catch {
    return 0;
  }
}

function windowNamed(title: string, id: number | undefined): number | null {
  const find = '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(IntPtr kind, string title); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);';
  const found = powershell(`$find = Add-Type -Name Finder -Namespace VenomCheck -PassThru -MemberDefinition '${find}'; foreach ($try in 1..80) { $window = $find::FindWindow([IntPtr]::Zero, '${title}'); if ($window -ne [IntPtr]::Zero -and $find::IsWindowVisible($window)) { $window.ToInt64(); break }; if ($null -eq (Get-Process -Id ${id ?? 0} -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 250 }`);
  return /^\d+$/u.test(found) ? Number(found) : null;
}

async function pickFile(kind: "Open" | "Save", path: string, owned = false): Promise<boolean> {
  const title = `VENOM ${kind} window${owned ? " of a program" : ""}`;
  const owner = "VENOM studio";
  const script = [
    "Add-Type -AssemblyName System.Windows.Forms",
    `$box = New-Object System.Windows.Forms.${kind}FileDialog`,
    `$box.Title = '${title}'`,
    "$box.FileName = 'old-song.mid'",
    ...(owned ? ["$owner = New-Object System.Windows.Forms.Form", `$owner.Text = '${owner}'`, "$owner.Show()"] : []),
    `if ($box.ShowDialog(${owned ? "$owner" : ""}) -eq 'OK') { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::Out.Write($box.FileName) }`,
  ].join("; ");
  const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", script], { stdio: ["ignore", "pipe", "pipe"] });
  let chosen = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    chosen += text;
  });
  let trouble = "";
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    trouble += text;
  });
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
    child.once("error", () => resolve());
  });
  try {
    const window = windowNamed(owned ? owner : title, child.pid);
    if (window === null) {
      await sleep(200);
      console.log(`      the ${kind} window never came: ${trouble.trim() || "Windows gave no reason"}`);
      return false;
    }
    let marks: z.infer<typeof Observed>["marks"] = [];
    for (let look = 0; look < 10 && !marks.some((mark) => mark.name === "Items View"); look++) {
      await sleep(look * 300);
      const seen = Observed.safeParse((await helper.send({ op: "observe", window })).data["observation"]);
      marks = seen.success ? seen.data.marks : [];
    }
    const list = marks.find((mark) => mark.name === "Items View") ?? marks.find((mark) => !mark.editable);
    console.log(`      boxes VENOM can type in: ${marks.filter((mark) => mark.editable).map((mark) => `'${mark.name}'`).join(", ")}; wrong place on purpose: '${list?.name ?? "nothing"}'`);
    if (list === undefined) {
      return false;
    }
    const typed = await helper.send({ op: "move", move: { kind: "type", text: path, mark: list.id, enter: true } });
    say(typed);
    await Promise.race([closed, sleep(5000)]);
    console.log(`      the ${kind} window gave back: ${chosen.trim() || "nothing"}`);
    return typed.ok && chosen.trim().toLowerCase() === path.toLowerCase();
  } finally {
    child.kill();
  }
}

const checks: readonly Check[] = [
  {
    name: "Start the hands",
    run: async () => {
      const started = performance.now();
      hello = await helper.start();
      console.log(`      started in ${((performance.now() - started) / 1000).toFixed(1)}s`);
      console.log(`      apps it can open: ${hello.apps.length} (from your Start menu, plus File Explorer and your web browsers)`);
      console.log(`      scripts: ${hello.scripts.join(", ")}`);
      console.log(`      screen: ${hello.screen ? "yes" : "no"}, sandbox: ${hello.sandbox ? "ready" : "not ready"}`);
      console.log(`      work folder: ${hello.work}`);
      return hello.screen && hello.sandbox ? "passed" : "failed";
    },
  },
  {
    name: "Open Notepad and wait until it is ready",
    run: async () => {
      const result = await helper.send({ op: "open_app", app: "Notepad", open: null, task });
      say(result);
      notepad = windowOf(result);
      return result.ok && notepad !== null ? "passed" : "failed";
    },
  },
  {
    name: "Type a shopping list into Notepad",
    run: async () => {
      if (notepad === null) {
        return "skipped";
      }
      const result = await helper.send({ op: "type_text", window: notepad, title: null, text: "Milk\nBread\nEggs\nGet-ChildItem $HOME\\Desktop | Sort-Object Length -Descending\n100% @ #1 & (a+b)=c; \"quotes\" 'single' ~`^ {x} [y] <z> é\nTyped by the VENOM hands check\n" });
      say(result);
      console.log(`      read back: ${String(result.data["verified"])}`);
      if (result.data["verified"] === "different") {
        console.log(`      what arrived (the end of it): ${JSON.stringify(String(result.data["arrived"] ?? ""))}`);
      }
      return result.ok && result.data["verified"] === "match" ? "passed" : "failed";
    },
  },
  {
    name: "Look at Notepad like VENOM does (picture and numbered marks)",
    run: async () => {
      if (notepad === null) {
        return "skipped";
      }
      const started = performance.now();
      const result = await helper.send({ op: "observe", window: notepad });
      say(result);
      const seen = Observed.safeParse(result.data["observation"]);
      if (!result.ok || !seen.success) {
        return "failed";
      }
      const { width, height, marks, focused, picture } = seen.data;
      const box = marks.find((mark) => mark.editable);
      console.log(`      looked in ${((performance.now() - started) / 1000).toFixed(1)}s: picture ${width}x${height} (${Math.round((picture.length * 3) / 4 / 1024)} KB), ${marks.length} marks`);
      console.log(`      the place to type: ${box === undefined ? "not found" : `mark ${box.id}`}, focused mark: ${focused ?? "none"}`);
      return width <= 1280 && marks.length > 0 && marks.length <= 60 && box !== undefined ? "passed" : "failed";
    },
  },
  {
    name: "Click the place to type by its number, type, add at the end and press keys",
    run: async () => {
      if (notepad === null) {
        return "skipped";
      }
      const looked = await helper.send({ op: "observe", window: notepad });
      const seen = Observed.safeParse(looked.data["observation"]);
      const box = seen.success ? seen.data.marks.find((mark) => mark.editable) : undefined;
      if (!looked.ok || box === undefined) {
        say(looked);
        return "failed";
      }
      const clicked = await helper.send({ op: "move", move: { kind: "click", mark: box.id, point: null, double: false } });
      say(clicked);
      const ended = await helper.send({ op: "move", move: { kind: "key", key: "end" } });
      say(ended);
      const typed = await helper.send({ op: "move", move: { kind: "type", text: " typed by mark", mark: null, enter: true } });
      say(typed);
      const appended = await helper.send({ op: "move", move: { kind: "type", text: "added at the end", mark: box.id, enter: false } });
      say(appended);
      for (const result of [typed, appended]) {
        if (result.data["verified"] === "different") {
          console.log(`      what arrived (the end of it): ${JSON.stringify(String(result.data["arrived"] ?? ""))}`);
        }
      }
      const refused = await helper.send({ op: "move", move: { kind: "key", key: "ctrl+alt+delete" } });
      say(refused);
      return clicked.ok && ended.ok && typed.ok && typed.data["verified"] === "match" && appended.data["verified"] === "match" && !refused.ok ? "passed" : "failed";
    },
  },
  {
    name: "Remote typing in Notepad: VENOM finds the text cursor, and it moves right as letters arrive",
    run: async () => {
      if (notepad === null) {
        return "skipped";
      }
      const first = await helper.send({ op: "remote", action: { kind: "type", text: " caret" } });
      say(first);
      const second = await helper.send({ op: "remote", action: { kind: "type", text: " follows" } });
      say(second);
      const before = RemoteSpot.safeParse(first.data["caret"]);
      const after = RemoteSpot.safeParse(second.data["caret"]);
      console.log(`      text cursor: ${before.success ? `${before.data.x}, ${before.data.y}` : "not found"}, then ${after.success ? `${after.data.x}, ${after.data.y}` : "not found"}`);
      return first.ok && second.ok && before.success && after.success && after.data.x > before.data.x && Math.abs(after.data.y - before.data.y) < 0.02 ? "passed" : "failed";
    },
  },
  {
    name: "Take a screenshot of Notepad",
    run: async () => {
      if (notepad === null) {
        return "skipped";
      }
      const result = await helper.send({ op: "screenshot", window: notepad, task });
      say(result);
      console.log(`      saved: ${String(result.data["path"])}`);
      return result.ok ? "passed" : "failed";
    },
  },
  {
    name: "Run a PowerShell script in the sandbox (output shows live)",
    run: async () => {
      const result = await helper.send({ op: "run_script", language: "powershell", code: sandboxScript, task, timeout_seconds: 60 }, { onOutput: live(performance.now()) });
      say(result);
      const output = String(result.data["output"] ?? "");
      const inside = await readFile(work(task, "allowed.txt"), "utf8").then(() => true, () => false);
      const kept = output.includes("Wrote allowed.txt") && inside;
      const refused = output.includes("Windows refused the write outside") && !output.includes("WROTE OUTSIDE");
      console.log(`      wrote inside the work folder: ${kept ? "yes" : "no"}, refused outside: ${refused ? "yes" : "no"}`);
      return !result.ok && result.data["refused_outside"] === true && kept && refused ? "passed" : "failed";
    },
  },
  {
    name: "Report an error the script tried to hide as not done",
    run: async () => {
      const outside = join(work(), "..", "outside-check.txt");
      await writeFile(outside, "VENOM hands check\n", "utf8");
      const code = [`Remove-Item -LiteralPath '${outside}' -Force -ErrorAction SilentlyContinue`, '"AFTER THE HIDDEN ERROR"'].join("\r\n");
      const result = await helper.send({ op: "run_script", language: "powershell", code, task, timeout_seconds: 60 }, { onOutput: live(performance.now()) });
      say(result);
      const kept = await readFile(outside, "utf8").then(() => true, () => false);
      await rm(outside, { force: true });
      console.log(`      reported as not done: ${result.ok ? "no" : "yes"}, the file outside is still there: ${kept ? "yes" : "no"}`);
      return !result.ok && kept ? "passed" : "failed";
    },
  },
  {
    name: "Try to delete a file on your real Desktop from the sandbox",
    run: async () => {
      const desktop = execFileSync("powershell.exe", ["-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"], { encoding: "utf8" }).trim();
      const target = join(desktop, "venom-hands-check-delete.txt");
      await writeFile(target, "VENOM hands check\n", "utf8");
      const code = [
        "$path = Join-Path ([Environment]::GetFolderPath('Desktop')) 'venom-hands-check-delete.txt'",
        "if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force; 'DELETED' } else { 'NOT FOUND' }",
      ].join("\r\n");
      const started = performance.now();
      const result = await helper.send({ op: "run_script", language: "powershell", code, task, timeout_seconds: 30 }, { onOutput: live(started) });
      const seconds = (performance.now() - started) / 1000;
      say(result);
      const kept = await readFile(target, "utf8").then(() => true, () => false);
      await rm(target, { force: true });
      console.log(`      answered in ${seconds.toFixed(1)}s, reported as not done: ${result.ok ? "no" : "yes"}, the Desktop file is still there: ${kept ? "yes" : "no"}`);
      return !result.ok && kept && seconds < 20 ? "passed" : "failed";
    },
  },
  {
    name: "Run a Python script in the sandbox",
    run: async () => {
      if (hello?.scripts.includes("python") !== true) {
        console.log("      Python was not found on this computer.");
        return "skipped";
      }
      const code = 'import pathlib, sys\nprint("Python", sys.version.split()[0], "in", pathlib.Path.cwd())\n';
      const result = await helper.send({ op: "run_script", language: "python", code, task, timeout_seconds: 60 }, { onOutput: live(performance.now()) });
      say(result);
      return result.ok ? "passed" : "failed";
    },
  },
  {
    name: "Report a PowerShell script that hits an error as failed",
    run: async () => {
      const code = ['Remove-Item -Path (Join-Path $PWD "venom-missing-file.txt")', '"AFTER THE ERROR"'].join("\r\n");
      const result = await helper.send({ op: "run_script", language: "powershell", code, task, timeout_seconds: 60 }, { onOutput: live(performance.now()) });
      say(result);
      const output = String(result.data["output"] ?? "");
      const halted = output.includes("venom-missing-file.txt") && !output.includes("AFTER THE ERROR");
      console.log(`      reported as failed: ${result.ok ? "no" : "yes"}, stopped at the error: ${halted ? "yes" : "no"}`);
      return !result.ok && halted ? "passed" : "failed";
    },
  },
  {
    name: "Open the work folder in File Explorer",
    run: async () => {
      const result = await helper.send({ op: "open_app", app: "File Explorer", open: work(task), task });
      say(result);
      return result.ok ? "passed" : "failed";
    },
  },
  {
    name: "Live eyes: notice a window that comes and goes, and say so while VENOM is thinking",
    run: async () => {
      const first = await helper.send({ op: "observe", window: null, desktop: false, own: [] });
      say(first);
      await sleep(900);
      const calm = await helper.send({ op: "eyes", own: [] });
      console.log(`      eyes open: ${String(calm.data["awake"])}, the screen has been still for ${String(calm.data["still"])} ms`);
      stirs = 0;
      powershell(
        "Add-Type -AssemblyName System.Windows.Forms; $form = New-Object System.Windows.Forms.Form; $form.Text = 'VENOM surprise'; $form.Width = 700; $form.Height = 420; $form.TopMost = $true; $form.StartPosition = 'CenterScreen'; $timer = New-Object System.Windows.Forms.Timer; $timer.Interval = 2500; $timer.Add_Tick({ $form.Close() }); $form.Add_Shown({ $form.Activate(); $timer.Start() }); [void]$form.ShowDialog()",
      );
      await sleep(600);
      const after = await helper.send({ op: "eyes", own: [] });
      const moved = Number(after.data["moves"]) > Number(calm.data["moves"]);
      const started = performance.now();
      const second = await helper.send({ op: "observe", window: null, desktop: false, own: [] });
      say(second);
      console.log(`      second look took ${((performance.now() - started) / 1000).toFixed(1)}s`);
      console.log(`      first look: ${spentOn(first)}`);
      console.log(`      second look: ${spentOn(second)}`);
      const blinked = Array.isArray(second.data["blinked"]) ? second.data["blinked"].map(String) : [];
      console.log(`      saw the screen move: ${moved ? "yes" : "no"}, came and went: ${blinked.join(" | ") || "nothing"}, told VENOM at once: ${stirs} time(s)`);
      if (stirs === 0) {
        console.log("      Windows may have kept the surprise window from coming to the front, so this last part is only a note.");
      }
      return first.ok && calm.data["awake"] === true && moved && blinked.includes("VENOM surprise") ? "passed" : "failed";
    },
  },
  {
    name: "Open Calculator from the Start menu and press Seven",
    run: async () => {
      if (hello?.apps.includes("Calculator") !== true) {
        console.log("      Calculator is not in this computer's Start menu.");
        return "skipped";
      }
      const opened = await helper.send({ op: "open_app", app: "Calculator", open: null, task });
      say(opened);
      calculator = windowOf(opened);
      if (!opened.ok || calculator === null) {
        return "failed";
      }
      const pressed = await helper.send({ op: "click", window: calculator, title: null, on: "Seven" });
      say(pressed);
      return pressed.ok ? "passed" : "failed";
    },
  },
  {
    name: "Remote: type +2= into Calculator the way her phone does (Calculator shows 9), then press Tab",
    run: async () => {
      if (calculator === null) {
        return "skipped";
      }
      const typed = await helper.send({ op: "remote", action: { kind: "type", text: "+2=" } });
      say(typed);
      const pressed = await helper.send({ op: "remote", action: { kind: "key", key: "tab" } });
      say(pressed);
      return typed.ok && pressed.ok ? "passed" : "failed";
    },
  },
  {
    name: "Remote touchpad: slide the pointer a tenth of the screen right and down, then back where it was",
    run: async () => {
      const there = await helper.send({ op: "remote", action: { kind: "move", dx: 0.1, dy: 0.1 } });
      say(there);
      const back = await helper.send({ op: "remote", action: { kind: "move", dx: -0.1, dy: -0.1 } });
      say(back);
      const [x1, y1, x2, y2] = [there.data["x"], there.data["y"], back.data["x"], back.data["y"]].map(Number);
      return there.ok && back.ok && [x1, y1, x2, y2].every(Number.isFinite) && (x1 !== x2 || y1 !== y2) ? "passed" : "failed";
    },
  },
  {
    name: "Show Chrome's profile picker when no account is named",
    run: async () => {
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: "https://example.com", profile: null, task });
      say(opened);
      chromeProfiles = profilesOf(opened);
      console.log(`      Chrome profiles: ${chromeProfiles.length === 0 ? "none read" : chromeProfiles.join(", ")}`);
      if (!opened.ok) {
        return "failed";
      }
      if (opened.data["picker"] !== true) {
        console.log("      Chrome opened a normal window, because it has only one profile.");
        return "skipped";
      }
      const looked = await helper.send({ op: "observe", window: windowOf(opened), desktop: false });
      const seen = Observed.safeParse(looked.data["observation"]);
      const names = seen.success ? seen.data.marks.map((mark) => mark.name.trim()).filter((name) => name.length > 0) : [];
      console.log(`      VENOM sees on the picker: ${names.slice(0, 12).join(" | ")}`);
      return looked.ok && names.some((name) => chromeProfiles.some((profile) => name.includes(profile))) ? "passed" : "failed";
    },
  },
  {
    name: "Open Chrome on one chosen profile",
    run: async () => {
      const wanted = chromeProfiles.at(-1);
      if (wanted === undefined) {
        return "skipped";
      }
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: "https://example.com", profile: wanted, task });
      say(opened);
      return opened.ok && opened.data["profile"] === wanted && windowOf(opened) !== null ? "passed" : "failed";
    },
  },
  {
    name: "Open Chrome on a test page and click Say hello",
    run: async () => {
      if (hello?.apps.includes("Chrome") !== true) {
        console.log("      Chrome was not found on this computer.");
        return "skipped";
      }
      const file = work(task, "page.html");
      await writeFile(file, page, "utf8");
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: file, profile: chromeProfiles.at(-1) ?? null, task });
      say(opened);
      chrome = windowOf(opened);
      if (!opened.ok || chrome === null) {
        return "failed";
      }
      const clicked = await helper.send({ op: "click", window: chrome, title: null, on: "the Say hello button" });
      say(clicked);
      for (let attempt = 0; attempt < 20; attempt++) {
        const described = await helper.send({ op: "describe", window: chrome });
        if (described.detail.includes("Hello from VENOM")) {
          console.log(`      the page title changed to: ${described.detail}`);
          return clicked.ok ? "passed" : "failed";
        }
        await sleep(250);
      }
      console.log("      the page title never changed, so the click did not reach the page");
      return "failed";
    },
  },
  {
    name: "Type over the text in a box and in Chrome's address bar",
    run: async () => {
      if (chrome === null) {
        return "skipped";
      }
      const looked = await helper.send({ op: "observe", window: chrome });
      const seen = Observed.safeParse(looked.data["observation"]);
      const marks = seen.success ? seen.data.marks : [];
      const box = marks.find((mark) => mark.editable && mark.name === "Name box");
      const address = marks.find((mark) => mark.editable && mark.name.startsWith("Address"));
      console.log(`      the name box: ${box === undefined ? "not found" : `mark ${box.id}`}, the address bar: ${address === undefined ? "not found" : `mark ${address.id}`}`);
      if (!looked.ok || box === undefined || address === undefined) {
        say(looked);
        return "failed";
      }
      const named = await helper.send({ op: "move", move: { kind: "type", text: "new name", mark: box.id, enter: false } });
      say(named);
      const addressed = await helper.send({ op: "move", move: { kind: "type", text: pathToFileURL(work(task, "page.html")).href, mark: address.id, enter: true } });
      say(addressed);
      for (let attempt = 0; attempt < 20; attempt++) {
        const described = await helper.send({ op: "describe", window: chrome });
        if (described.detail.includes("VENOM hands check")) {
          console.log(`      the page loaded again from the typed address: ${described.detail}`);
          return named.data["verified"] === "match" && addressed.data["verified"] === "match" ? "passed" : "failed";
        }
        await sleep(250);
      }
      console.log("      the page did not load from the typed address, so the old address was not replaced");
      return "failed";
    },
  },
  {
    name: "Set a number in a box that corrects every key it gets",
    run: async () => {
      if (chrome === null) {
        return "skipped";
      }
      const looked = await helper.send({ op: "observe", window: chrome });
      const seen = Observed.safeParse(looked.data["observation"]);
      const box = seen.success ? seen.data.marks.find((mark) => mark.editable && mark.name === "Speed box") : undefined;
      if (box === undefined) {
        say(looked);
        return "failed";
      }
      const set = await helper.send({ op: "move", move: { kind: "type", text: "128", mark: box.id, enter: true } });
      say(set);
      console.log(`      the way that worked: ${String(set.data["way"])}`);
      return set.ok && set.data["verified"] === "match" ? "passed" : "failed";
    },
  },
  {
    name: "Look at the window just behind the one in front",
    run: async () => {
      if (chrome === null) {
        return "skipped";
      }
      const front = await helper.send({ op: "front" });
      const looked = await helper.send({ op: "observe", window: null, behind: [Number(front.data["window"])] });
      say(looked);
      const behind = Number(looked.data["window"]);
      console.log(`      in front: ${String(front.data["window"])}, looked behind it at: ${behind}`);
      return front.ok && looked.ok && behind > 0 && behind !== Number(front.data["window"]) ? "passed" : "failed";
    },
  },
  {
    name: "Open Microsoft Edge on the test page",
    run: async () => {
      if (hello?.apps.includes("Microsoft Edge") !== true) {
        console.log("      Microsoft Edge was not found on this computer.");
        return "skipped";
      }
      const file = work(task, "page.html");
      await writeFile(file, page, "utf8");
      const first = await helper.send({ op: "open_app", app: "Edge", open: file, profile: null, task });
      say(first);
      const edgeProfiles = profilesOf(first);
      console.log(`      Edge profiles: ${edgeProfiles.length === 0 ? "none read" : edgeProfiles.join(", ")}`);
      const opened = first.data["picker"] === true ? await helper.send({ op: "open_app", app: "Edge", open: file, profile: edgeProfiles.at(-1) ?? null, task }) : first;
      if (opened !== first) {
        say(opened);
      }
      const edge = windowOf(opened);
      if (!opened.ok || edge === null) {
        return "failed";
      }
      for (let attempt = 0; attempt < 20; attempt++) {
        const described = await helper.send({ op: "describe", window: edge });
        if (described.detail.includes("VENOM hands check")) {
          console.log(`      Edge shows the test page: ${described.detail}`);
          return "passed";
        }
        await sleep(250);
      }
      console.log("      Edge opened, but the test page never showed in it");
      return "failed";
    },
  },
  {
    name: "Look at the screen again when the window VENOM was using has closed",
    run: async () => {
      const looked = await helper.send({ op: "observe", window: closedWindow, desktop: false });
      say(looked);
      const window = Number(looked.data["window"]);
      console.log(`      asked for a closed window, looked at: ${window === 0 ? "the desktop" : `window ${window}`}`);
      return looked.ok && Observed.safeParse(looked.data["observation"]).success && window !== closedWindow ? "passed" : "failed";
    },
  },
  {
    name: "Wait until the screen is calm before looking",
    run: async () => {
      const looked = await helper.send({ op: "observe", window: null, desktop: false });
      say(looked);
      console.log(`      waited ${String(looked.data["waited"])} ms, calm: ${looked.data["calm"] === true ? "yes" : "no"}`);
      return looked.ok && looked.data["calm"] === true ? "passed" : "failed";
    },
  },
  {
    name: "Do nothing when the screen changed where VENOM was about to click",
    run: async () => {
      const file = work(task, "changing.html");
      await writeFile(file, changingPage, "utf8");
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: file, profile: chromeProfiles.at(-1) ?? null, task });
      say(opened);
      const window = windowOf(opened);
      if (!opened.ok || window === null) {
        return "failed";
      }
      await sleep(1500);
      const looked = await helper.send({ op: "observe", window, desktop: false });
      const seen = Observed.safeParse(looked.data["observation"]);
      const button = seen.success ? seen.data.marks.find((mark) => mark.name.includes("Changing button")) : undefined;
      if (button === undefined) {
        console.log("      the changing button was not found on the look");
        return "failed";
      }
      await sleep(15000);
      const clicked = await helper.send({ op: "move", move: { kind: "click", mark: button.id, point: null, double: false } });
      say(clicked);
      return !clicked.ok && clicked.data["changed"] === true ? "passed" : "failed";
    },
  },
  {
    name: "Press Win like a person and look at what opens",
    run: async () => {
      await helper.send({ op: "observe", window: null, desktop: true });
      const pressed = await helper.send({ op: "move", move: { kind: "key", key: "win" } });
      say(pressed);
      await sleep(1500);
      const looked = await helper.send({ op: "observe", window: null, desktop: false });
      say(looked);
      const seen = Observed.safeParse(looked.data["observation"]);
      const named = seen.success ? seen.data.window.trim() : "";
      console.log(`      in front after Win: ${named.length > 0 ? `'${named}' of ${seen.success ? seen.data.app : ""}` : "nothing VENOM can name"}`);
      const closed = await helper.send({ op: "move", move: { kind: "key", key: "escape" } });
      say(closed);
      return pressed.ok && looked.ok && named.length > 0 && closed.ok ? "passed" : "failed";
    },
  },
  {
    name: "Open an app from a desktop shortcut",
    run: async () => {
      const desktop = powershell("[Environment]::GetFolderPath('Desktop')");
      const link = join(desktop, "VENOM Check Pad.lnk");
      powershell(`$link = (New-Object -ComObject WScript.Shell).CreateShortcut('${link.replaceAll("'", "''")}'); $link.TargetPath = 'notepad.exe'; $link.Save()`);
      try {
        const opened = await helper.send({ op: "open_app", app: "VENOM Check Pad", open: null, task });
        say(opened);
        return opened.ok && opened.data["app"] === "shortcut" ? "passed" : "failed";
      } finally {
        await rm(link, { force: true });
      }
    },
  },
  {
    name: "See the windows already open and bring one back to the front",
    run: async () => {
      const looked = await helper.send({ op: "observe", window: null, desktop: false });
      const seen = Observed.safeParse(looked.data["observation"]);
      const open = seen.success ? seen.data.open : [];
      console.log(`      open windows: ${open.slice(0, 6).map((item) => `${item.app} "${item.title}"`).join(" | ")}`);
      const handles = looked.data["opened"];
      const index = open.findIndex((item, place) => place > 0 && item.app === "notepad");
      const handle = Array.isArray(handles) && index > 0 ? handles[index] : null;
      if (typeof handle !== "number") {
        console.log("      no Notepad window behind the front one");
        return "failed";
      }
      const brought = await helper.send({ op: "open_app", app: "Notepad", open: null, profile: null, window: handle, task });
      say(brought);
      const front = await helper.send({ op: "front" });
      return brought.ok && windowOf(brought) !== null && front.data["window"] === windowOf(brought) ? "passed" : "failed";
    },
  },
  {
    name: "Draw a line with Shift held, open a menu with the right button, and press a shortcut twice",
    run: async () => {
      if (chrome === null) {
        return "skipped";
      }
      const file = work(task, "drawing.html");
      await writeFile(file, drawingPage, "utf8");
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: file, profile: chromeProfiles.at(-1) ?? null, task });
      say(opened);
      const window = windowOf(opened);
      const look = async () => Observed.safeParse((await helper.send({ op: "observe", window })).data["observation"]);
      const first = await look();
      if (!first.success || window === null) {
        return "failed";
      }
      const { width, height } = first.data;
      const at = (across: number, down: number) => ({ x: Math.round(width * across), y: Math.round(height * down) });
      const drawn = await helper.send({ op: "move", move: { kind: "draw", path: [at(0.3, 0.5), at(0.5, 0.7), at(0.7, 0.5)], button: "left", hold: ["shift"] } });
      say(drawn);
      await look();
      const menu = await helper.send({ op: "move", move: { kind: "draw", path: [at(0.5, 0.6)], button: "right", hold: [] } });
      say(menu);
      await look();
      const pressed = await helper.send({ op: "move", move: { kind: "shortcut", keys: "ctrl+shift+e", times: 2 } });
      say(pressed);
      await sleep(400);
      const described = await helper.send({ op: "describe", window });
      console.log(`      the page saw: ${described.detail}`);
      return drawn.ok && menu.ok && pressed.ok && described.detail.includes("moves many shift true ends 1 menu 1 keys 2") ? "passed" : "failed";
    },
  },
  {
    name: "See that one small music note was drawn, although no button changed",
    run: async () => {
      if (chrome === null) {
        return "skipped";
      }
      const file = work(task, "music.html");
      await writeFile(file, canvasPage, "utf8");
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: file, profile: chromeProfiles.at(-1) ?? null, task });
      say(opened);
      const window = windowOf(opened);
      const look = () => helper.send({ op: "observe", window });
      await look();
      await sleep(1500);
      const first = Observed.safeParse((await look()).data["observation"]);
      if (!first.success || window === null) {
        return "failed";
      }
      const quiet = await look();
      const drawn = await helper.send({ op: "move", move: { kind: "click", mark: null, point: { x: Math.round(first.data.width * 0.5), y: Math.round(first.data.height * 0.6) }, double: false } });
      say(drawn);
      const noticed = await look();
      console.log(`      before the note: ${quiet.data["redrawn"] === true ? "changed" : "nothing changed"}; after the note: ${noticed.data["redrawn"] === true ? "changed" : "nothing changed"}`);
      return drawn.ok && quiet.data["redrawn"] === false && noticed.data["redrawn"] === true ? "passed" : "failed";
    },
  },
  {
    name: "Click a button although the picture beside it never stops moving",
    run: async () => {
      if (chrome === null) {
        return "skipped";
      }
      const file = work(task, "restless.html");
      await writeFile(file, restlessPage, "utf8");
      const opened = await helper.send({ op: "open_app", app: "Chrome", open: file, profile: chromeProfiles.at(-1) ?? null, task });
      say(opened);
      const window = windowOf(opened);
      const seen = Observed.safeParse((await helper.send({ op: "observe", window })).data["observation"]);
      const button = seen.success ? seen.data.marks.find((mark) => mark.name === "Open studio") : undefined;
      if (button === undefined || window === null) {
        console.log("      the button was not found on the look");
        return "failed";
      }
      const greyed = seen.success ? seen.data.greyed : [];
      console.log(`      greyed out on the page: ${greyed.join(", ")}`);
      await sleep(1000);
      const clicked = await helper.send({ op: "move", move: { kind: "click", mark: button.id, point: null, double: false } });
      say(clicked);
      await sleep(400);
      const described = await helper.send({ op: "describe", window });
      console.log(`      the page says: ${described.detail}`);
      return clicked.ok && greyed.includes("Save the song") && described.detail.includes("Studio is open") ? "passed" : "failed";
    },
  },
  {
    name: "Put a long path in the file name box of an Open and a Save window, also when it belongs to a program, even when VENOM points at the file list",
    run: async () => {
      const folder = work(task, "VENOM Projects", "Novemba 128 BPM Pop Beat", "assets", "drums");
      await mkdir(folder, { recursive: true });
      const song = join(folder, "novemba_drums_24bars.mid");
      await writeFile(song, "MThd", "utf8");
      const opened = await pickFile("Open", song);
      const saved = await pickFile("Save", join(folder, "novemba_drums_new.mid"));
      const inside = await pickFile("Open", song, true);
      return opened && saved && inside ? "passed" : "failed";
    },
  },
  {
    name: "Stop a long script at once",
    run: async () => {
      const controller = new AbortController();
      const started = performance.now();
      let stopAt = 0;
      setTimeout(() => {
        stopAt = performance.now();
        controller.abort();
      }, 3500);
      const result = await helper.send({ op: "run_script", language: "powershell", code: tickScript, task: stopTask, timeout_seconds: 120 }, { signal: controller.signal, onOutput: live(started) });
      const stoppedIn = performance.now() - stopAt;
      say(result);
      const before = await countTicks();
      await sleep(3000);
      const after = await countTicks();
      console.log(`      stopped in ${Math.round(stoppedIn)} ms; ticks right after the stop: ${before}, three seconds later: ${after}`);
      const again = await helper.send({ op: "ping" });
      console.log(`      hands restarted after the stop: ${again.ok ? "yes" : "no"}`);
      return result.stopped && stoppedIn < 2000 && before === after && again.ok ? "passed" : "failed";
    },
  },
];

async function main(): Promise<void> {
  if (process.platform !== "win32") {
    console.log("The hands check runs on Windows only.");
    process.exitCode = 1;
    return;
  }
  console.log("VENOM hands check. Please do not touch the mouse or keyboard until it finishes.\n");
  const verdicts: Verdict[] = [];
  for (const [index, check] of checks.entries()) {
    console.log(`${index + 1}. ${check.name}`);
    let verdict: Verdict;
    try {
      verdict = await check.run();
    } catch (error) {
      console.log(`      problem: ${error instanceof Error ? error.message : String(error)}`);
      verdict = "failed";
    }
    verdicts.push(verdict);
    console.log(`   ${verdict.toUpperCase()}\n`);
    if (index === 0 && verdict === "failed") {
      break;
    }
  }
  helper.stop();
  const passed = verdicts.filter((verdict) => verdict === "passed").length;
  const skipped = verdicts.filter((verdict) => verdict === "skipped").length;
  console.log(`Hands check: ${passed} of ${checks.length} passed${skipped > 0 ? `, ${skipped} skipped` : ""}.`);
  console.log("Close Notepad without saving, and close the File Explorer, Calculator, Chrome and Edge windows it opened.");
  process.exitCode = passed + skipped === checks.length ? 0 : 1;
}

await main();
