import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { screenLimits } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runCommand, type RunOptions } from "../src/main/commands.ts";

const standIn = `
const script = Buffer.from(process.argv[process.argv.indexOf("-EncodedCommand") + 1], "base64").toString("utf16le");
if (script.includes("say-hello")) { process.stdout.write("hello\\r\\n\\u001b[32mworld\\u001b[0m\\r\\n"); process.exit(0); }
if (script.includes("break-it")) { process.stderr.write("break-it : The term 'break-it' is not recognized\\n"); process.exit(1); }
if (script.includes("say-names")) { process.stdout.write(Object.keys(process.env).join(" ")); process.exit(0); }
if (script.includes("say-where")) { process.stdout.write(process.cwd()); process.exit(0); }
if (script.includes("leave-server")) { require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 9000)"], { stdio: "inherit" }).unref(); process.stdout.write("started"); process.exit(0); }
if (script.includes("say-lots")) { process.stdout.write("x".repeat(70000)); process.exit(0); }
if (script.includes("say-nothing")) { process.exit(0); }
if (script.includes("show-script")) { process.stdout.write(script); process.exit(0); }
setInterval(() => {}, 1000);
`;

let folder = "";
let options: RunOptions = {};

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "venom-run-"));
  const shell = join(folder, "stand-in.cjs");
  await writeFile(shell, standIn);
  options = { shell: process.execPath, before: [shell] };
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const run = (command: string, more: RunOptions = {}, signal = new AbortController().signal) => runCommand(command, signal, { ...options, ...more });

describe("VENOM runs a command itself and reads what it printed", () => {
  it("hands back what it printed, cleaned of colours and Windows line endings, and says how it went", async () => {
    const done = await run("say-hello");
    expect(done).toMatchObject({ kind: "ran", worked: true, ran: { command: "say-hello", output: "hello\nworld", code: 0, cut: false } });
    expect(done.kind === "ran" && done.summary).toMatch(/^Ran it in \d+\.\d s; it printed 2 lines, in your next look\.$/);
  });

  it("counts a command that ended with an error or found nothing as run, and keeps what it printed so the brain can judge it", async () => {
    const done = await run("break-it");
    expect(done).toMatchObject({ kind: "ran", worked: true, ran: { output: "break-it : The term 'break-it' is not recognized", code: 1 } });
    expect(done.kind === "ran" && done.summary).toMatch(/^Ran it in \d+\.\d s and it ended with exit code 1, which can mean an error or simply nothing found; it printed 1 line, in your next look\.$/);
  });

  it("says when a command printed nothing, and cuts a very long output short", async () => {
    expect(await run("say-nothing")).toMatchObject({ kind: "ran", worked: true, ran: { output: "", cut: false } });
    const long = await run("say-lots");
    expect(long.kind === "ran" && [long.ran.output.length, long.ran.cut]).toEqual([screenLimits.readText, true]);
  });

  it("wraps her command so errors are printed and the exit code is honest", async () => {
    const done = await run("Get-CimInstance Win32_BIOS\nshow-script");
    const script = done.kind === "ran" ? done.ran.output : "";
    expect(script).toContain("& {\nGet-CimInstance Win32_BIOS\nshow-script\n} 2>&1 | ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { $venomShown = $true }; $_ } | Out-String -Width 200 -Stream");
    expect(script).toContain("$ProgressPreference = 'SilentlyContinue'");
    expect(script).toContain("if ($venomShown) { exit 1 }");
    expect(script).not.toContain("$Error");
  });

  it("stops a command that runs too long, and stops at once when she presses stop", async () => {
    const slow = await run("wait-forever", { seconds: 1 });
    expect(slow).toMatchObject({ kind: "ran", worked: false, ran: { code: null } });
    expect(slow.kind === "ran" && slow.summary).toBe("It ran for 1 s without finishing, so I stopped it; it printed nothing.");
    const stopper = new AbortController();
    const stopped = run("wait-forever", {}, stopper.signal);
    setTimeout(() => stopper.abort(), 300);
    expect(await stopped).toEqual({ kind: "stopped" });
  });

  it("says so in plain words when PowerShell cannot start", async () => {
    const done = await runCommand("Get-Date", new AbortController().signal, { shell: join(folder, "missing-shell") });
    expect(done).toMatchObject({ kind: "unrun", detail: expect.stringContaining("I could not start PowerShell to run it") });
  });
});

describe("commands for a project VENOM builds", () => {
  it("runs inside the project folder, with tools it installed a moment ago already found", async () => {
    const inside = await mkdtemp(join(tmpdir(), "venom-inside-"));
    const done = await run("say-where", { folder: inside });
    expect(done.kind === "ran" && done.ran.output.endsWith(inside.split(/[\\/]/u).pop() ?? "")).toBe(true);
    const shown = await run("show-script", { folder: inside });
    expect(shown.kind === "ran" && shown.ran.output).toContain("GetEnvironmentVariable('Path', 'User')");
    expect(shown.kind === "ran" && shown.ran.output).toContain("NativeCommandError*");
    await rm(inside, { recursive: true, force: true });
  });

  it("never hands her own keys, or VENOM's own settings, to a project's commands", async () => {
    const hers = ["OPENROUTER_API_KEY", "GITHUB_TOKEN", "DB_PASSWORD", "AWS_SECRET_ACCESS_KEY", "OPENAI_APIKEY"];
    const venoms = ["NODE_ENV", "NODE_ENV_ELECTRON_VITE", "ELECTRON_RENDERER_URL"];
    const harmless = ["VENOM_KEYBOARD", "NODE_USE_SYSTEM_CA"];
    for (const name of [...hers, ...venoms, ...harmless]) {
      vi.stubEnv(name, "private");
    }
    const done = await run("say-names", { folder });
    vi.unstubAllEnvs();
    const names = done.kind === "ran" ? done.ran.output.split(" ") : [];
    expect(names.filter((name) => [...hers, ...venoms].includes(name))).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(harmless));
  });

  it("keeps the end of a long output, where the errors stand", async () => {
    const done = await run("say-lots", { newest: 500 });
    expect(done).toMatchObject({ kind: "ran", ran: { cut: true, code: 0 } });
    expect(done.kind === "ran" && done.ran.output.length).toBe(500);
  });

  it("does not wait for a server the command left running", async () => {
    const started = Date.now();
    const done = await run("leave-server", { newest: 500, seconds: 8 });
    expect(done).toMatchObject({ kind: "ran", ran: { output: "started", code: 0 } });
    expect(Date.now() - started).toBeLessThan(6000);
  });
});
