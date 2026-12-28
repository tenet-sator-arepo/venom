import { spawn } from "node:child_process";
import { screenLimits, type CommandOutput } from "@venom/contracts";

export type CommandRan =
  | { readonly kind: "ran"; readonly ran: CommandOutput; readonly worked: boolean; readonly summary: string }
  | { readonly kind: "unrun"; readonly detail: string }
  | { readonly kind: "stopped" };

export type CommandRunner = (command: string, signal: AbortSignal) => Promise<CommandRan>;

export interface RunOptions {
  readonly shell?: string;
  readonly before?: readonly string[];
  readonly seconds?: number;
  readonly folder?: string;
  readonly newest?: number;
  readonly heard?: (text: string) => void;
}

const detailLimit = 300;
const lingerMs = 1500;
const toolErrors = 'if ($_ -is [System.Management.Automation.ErrorRecord]) { if ("$($_.FullyQualifiedErrorId)" -like "NativeCommandError*") { $_.Exception.Message } else { $venomShown = $true; $_ } } else { $_ }';
const freshPath = "$env:PATH = (@([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'), $env:PATH) | Where-Object { $_ }) -join [IO.Path]::PathSeparator";
const privateName = /(?:^|_)(?:\w*KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|CREDENTIALS?)(?:_|$)/iu;
const ownName = /^(?:NODE_ENV|NODE_ENV_ELECTRON_VITE|ELECTRON_\w+)$/iu;
const escapes = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

function clip(text: string, limit = detailLimit): string {
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function script(command: string, fresh: boolean): string {
  return [
    ...(fresh ? [freshPath] : []),
    "$ProgressPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$global:LASTEXITCODE = 0",
    "$venomShown = $false",
    `& {\n${command}\n} 2>&1 | ForEach-Object { ${fresh ? toolErrors : "if ($_ -is [System.Management.Automation.ErrorRecord]) { $venomShown = $true }; $_"} } | Out-String -Width 200 -Stream`,
    "if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }",
    "if ($venomShown) { exit 1 }",
    "exit 0",
  ].join("\n");
}

export function withoutHers(all: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(all).filter(([name]) => !privateName.test(name) && !ownName.test(name)));
}

function stopTree(pid: number | undefined): void {
  if (pid === undefined) {
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
    return;
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
}

function printed(text: string): string {
  return text.replace(escapes, "").replace(/\r\n?/g, "\n").trimEnd();
}

function told(output: string, code: number | null, seconds: string, limit: number | null): { worked: boolean; summary: string } {
  const lines = output === "" ? 0 : output.split("\n").length;
  const what = lines === 0 ? "it printed nothing" : `it printed ${lines} ${lines === 1 ? "line" : "lines"}, in your next look`;
  if (limit !== null) {
    return { worked: false, summary: clip(`It ran for ${limit} s without finishing, so I stopped it; ${what}.`) };
  }
  if (code === 0) {
    return { worked: true, summary: clip(`Ran it in ${seconds} s; ${what}.`) };
  }
  return { worked: true, summary: clip(`Ran it in ${seconds} s and it ended with exit code ${code ?? "none"}, which can mean an error or simply nothing found; ${what}.`) };
}

export function runCommand(command: string, signal: AbortSignal, options: RunOptions = {}): Promise<CommandRan> {
  const allowed = options.seconds ?? screenLimits.runSeconds;
  const shell = options.shell ?? "powershell.exe";
  const encoded = Buffer.from(script(command, options.folder !== undefined), "utf16le").toString("base64");
  if (signal.aborted) {
    return Promise.resolve({ kind: "stopped" });
  }
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(shell, [...(options.before ?? []), "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...(options.folder === undefined ? {} : { cwd: options.folder, env: withoutHers(process.env) }) });
    const newest = options.newest;
    let text = "";
    let cut = false;
    let ended: "time" | "stopped" | null = null;
    const take = (chunk: Buffer) => {
      options.heard?.(chunk.toString("utf8").replace(escapes, ""));
      if (newest !== undefined) {
        text += chunk.toString("utf8");
        cut ||= text.length > newest;
        text = text.slice(-newest);
        return;
      }
      if (cut) {
        return;
      }
      text += chunk.toString("utf8");
      if (text.length > screenLimits.readText) {
        text = text.slice(0, screenLimits.readText);
        cut = true;
      }
    };
    const end = (why: "time" | "stopped") => {
      ended ??= why;
      stopTree(child.pid);
    };
    const timer = setTimeout(() => end("time"), allowed * 1000);
    const stop = () => end("stopped");
    const settle = (result: CommandRan) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      resolve(result);
    };
    signal.addEventListener("abort", stop, { once: true });
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", (error) => settle({ kind: "unrun", detail: clip(`I could not start PowerShell to run it: ${error.message}`) }));
    const close = (code: number | null) => {
      if (ended === "stopped") {
        settle({ kind: "stopped" });
        return;
      }
      const output = printed(text);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const exitCode = ended === "time" ? null : code;
      const { worked, summary } = told(output, exitCode, seconds, ended === "time" ? allowed : null);
      settle({ kind: "ran", ran: { command: clip(command, screenLimits.command), output, code: exitCode, cut }, worked, summary });
    };
    child.on("close", close);
    if (newest !== undefined) {
      child.on("exit", (code) => {
        setTimeout(() => {
          close(code);
          child.stdout.destroy();
          child.stderr.destroy();
        }, lingerMs);
      });
    }
  });
}
