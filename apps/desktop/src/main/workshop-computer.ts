import { buildLimits } from "@venom/contracts";
import type { CommandRan, RunOptions } from "./commands.ts";

export interface Tool {
  readonly name: string;
  readonly version: string;
}

export interface Program {
  readonly name: string;
  readonly exe: string | null;
  readonly app: string;
}

export interface Computer {
  readonly tools: readonly Tool[];
  readonly programs: readonly Program[];
}

export const noComputer: Computer = { tools: [], programs: [] };

const tools = ["node", "npm", "pnpm", "yarn", "bun", "deno", "python", "py", "uv", "git", "dotnet", "java", "javac", "go", "rustc", "cargo", "php", "composer", "ruby", "perl", "R", "Rscript", "gcc", "clang", "cmake", "flutter", "docker", "ffmpeg", "magick", "pandoc", "latex", "sqlite3", "psql", "mysql", "gh", "code", "winget"] as const;
const lookSeconds = 60;
const noise = /\b(?:uninstall|remove|help|readme|manual|documentation|release notes|license|website|web site|faqs?|updater?|troubleshoot|repair)\b/iu;

const survey = [
  `foreach ($name in ${tools.map((tool) => `'${tool}'`).join(",")}) { $found = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike '*\\WindowsApps\\python*' } | Select-Object -First 1; if ($found) { "T|$name|$($found.Version)" } }`,
  "$shell = New-Object -ComObject WScript.Shell",
  "$places = @([Environment]::GetFolderPath('CommonStartMenu'), [Environment]::GetFolderPath('StartMenu'))",
  "$exes = @{}",
  "Get-ChildItem -LiteralPath $places -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { $target = $shell.CreateShortcut($_.FullName).TargetPath; if ($target -like '*.exe' -and (Test-Path -LiteralPath $target)) { $exes[$_.BaseName] = $target } }",
  'Get-StartApps | ForEach-Object { "P|$($_.Name)|$($exes[$_.Name])|$($_.AppID)" }',
].join("\n");

export function readSurvey(printed: string): Computer {
  const foundTools: Tool[] = [];
  const programs = new Map<string, Program>();
  for (const line of printed.split(/\r?\n/u)) {
    const [kind, name = "", third = "", app = ""] = line.trim().split("|");
    if (kind === "T" && name !== "") {
      foundTools.push({ name, version: /^0(?:\.0)*$/u.test(third) ? "" : third.replace(/(?:\.0)+$/u, "") });
    } else if (kind === "P" && name !== "" && app !== "" && !noise.test(name) && !/^https?:/iu.test(app) && !programs.has(name.toLowerCase())) {
      programs.set(name.toLowerCase(), { name, exe: third === "" ? null : third, app });
    }
  }
  return { tools: foundTools, programs: [...programs.values()] };
}

export function computerOf(run: (command: string, signal: AbortSignal, options: RunOptions) => Promise<CommandRan>, home: string, keepMs = 10 * 60_000): (signal: AbortSignal) => Promise<Computer> {
  let known: { readonly at: number; readonly computer: Computer } | null = null;
  return async (signal) => {
    if (known !== null && Date.now() - known.at < keepMs) {
      return known.computer;
    }
    const result = await run(survey, signal, { folder: home, seconds: lookSeconds, newest: 200_000 });
    const computer = result.kind === "ran" ? readSurvey(result.ran.output) : noComputer;
    if (computer.programs.length > 0) {
      known = { at: Date.now(), computer };
    }
    return computer;
  };
}

export function computerWords({ tools: ready, programs }: Computer): string {
  if (ready.length === 0 && programs.length === 0) {
    return "VENOM could not look at what is on her computer.";
  }
  const words = [`Tools that work from the command line: ${ready.map(({ name, version }) => `${name}${version === "" ? "" : ` ${version}`}`).join(", ") || "none"}.`];
  const names: string[] = [];
  let room = buildLimits.computer - 2500 - (words[0]?.length ?? 0);
  for (const { name } of programs) {
    room -= name.length + 2;
    if (room < 0) {
      break;
    }
    names.push(name);
  }
  return [...words, `Programs: ${names.join("; ") || "none"}.`].join("\n");
}

export function programNamed(computer: Computer, name: string | null): Program | null {
  const wanted = name?.trim().toLowerCase() ?? "";
  return wanted === "" ? null : (computer.programs.find((program) => program.name.toLowerCase() === wanted) ?? null);
}

export function onHere(computer: Computer, names: readonly string[]): string[] {
  const known = new Map([...computer.programs.map(({ name }) => [name.toLowerCase(), name] as const), ...computer.tools.map(({ name, version }) => [name.toLowerCase(), version === "" ? name : `${name} ${version}`] as const)]);
  return [...new Set(names.flatMap((name) => known.get(name.trim().toLowerCase()) ?? known.get(name.trim().toLowerCase().split(" ")[0] ?? "") ?? []))];
}
