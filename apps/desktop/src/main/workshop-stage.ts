import { spawn } from "node:child_process";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { basename, extname, join, win32 } from "node:path";
import { withoutHers } from "./commands.ts";
import { programNamed, type Computer, type Program } from "./workshop-computer.ts";

export interface Stage {
  readonly begin: (scene: { readonly job: string; readonly name: string; readonly folder: string; readonly program: Program | null }) => Promise<void>;
  readonly edits: (program: Program | null) => boolean;
  readonly file: (path: string, line: number, folder: string, program: Program | null) => void;
  readonly print: (text: string) => void;
  readonly show: (at: string, program: string | null, computer: Computer) => Promise<string>;
  readonly end: () => void;
}

export interface StageOptions {
  readonly place: string;
  readonly openPath: (path: string) => Promise<string>;
  readonly openPage: (address: string) => void;
  readonly launch?: (exe: string, args: readonly string[], window: boolean, closed: () => void) => { readonly stop: () => void };
}

type Editor = { readonly folder: (folder: string) => string[]; readonly file: (path: string, line: number, folder: string) => string[] };

const codeLike: Editor = { folder: (folder) => ["--new-window", folder], file: (path, line, folder) => ["--new-window", folder, "--goto", `${path}:${line}`] };
const jetbrains: Editor = { folder: (folder) => [folder], file: (path, line) => ["--line", String(line), path] };
const plain: Editor = { folder: () => [], file: (path) => [path] };
const editors: Readonly<Record<string, Editor>> = {
  "code.exe": codeLike,
  "code - insiders.exe": codeLike,
  "cursor.exe": codeLike,
  "windsurf.exe": codeLike,
  "vscodium.exe": codeLike,
  "idea64.exe": jetbrains,
  "pycharm64.exe": jetbrains,
  "webstorm64.exe": jetbrains,
  "phpstorm64.exe": jetbrains,
  "rider64.exe": jetbrains,
  "notepad++.exe": plain,
  "sublime_text.exe": plain,
};
const starts = new Set([".exe", ".com", ".bat", ".cmd", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".msi", ".msp", ".scr", ".pif", ".reg", ".lnk", ".url", ".jar", ".cpl", ".msc", ".appref-ms", ".py", ".pyw"]);

function editorOf(program: Program | null): Editor | undefined {
  return program?.exe == null ? undefined : editors[win32.basename(program.exe).toLowerCase()];
}

export function editorHere(computer: Computer): Program | null {
  return computer.programs.find((program) => editorOf(program) === codeLike) ?? computer.programs.find((program) => editorOf(program) !== undefined) ?? null;
}

function launched(exe: string, args: readonly string[], window: boolean, closed: () => void): { readonly stop: () => void } {
  const child = spawn(exe, [...args], { detached: true, windowsHide: !window, stdio: "ignore", env: withoutHers(process.env) });
  child.on("error", (error) => console.warn("[venom] could not open a program for the job", error.message));
  child.on("exit", closed);
  child.unref();
  return { stop: () => void child.kill() };
}

function quoted(text: string): string {
  return `'${text.replace(/['\u2018-\u201b]/gu, "$&$&")}'`;
}

export function stageOf({ place, openPath, openPage, launch = launched }: StageOptions): Stage {
  let terminal: { readonly job: string; readonly stop: () => void } | null = null;
  let feed: string | null = null;
  let project: string | null = null;
  const nothing = (): void => undefined;
  let written: Promise<unknown> = Promise.resolve();

  return {
    begin: async ({ job, name, folder, program }) => {
      project = folder;
      if (terminal?.job === job) {
        return;
      }
      terminal?.stop();
      const paper = join(place, `${job.replace(/[^\w-]/gu, "")}.txt`);
      await mkdir(place, { recursive: true });
      await writeFile(paper, `\ufeffVENOM works here on ${name}\r\n${folder}\r\n`, "utf8");
      feed = paper;
      const script = `$Host.UI.RawUI.WindowTitle = ${quoted(`VENOM works: ${name}`)}\nGet-Content -LiteralPath ${quoted(paper)} -Wait -Encoding UTF8`;
      const mine: { readonly job: string; readonly stop: () => void } = { job, stop: launch("powershell.exe", ["-NoLogo", "-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], true, () => {
        if (terminal === mine) {
          terminal = null;
        }
      }).stop };
      terminal = mine;
      const editor = editorOf(program);
      const args = editor?.folder(folder) ?? [];
      if (program?.exe != null && args.length > 0) {
        launch(program.exe, args, true, nothing);
      }
    },
    edits: (program) => editorOf(program) !== undefined,
    file: (path, line, folder, program) => {
      const editor = editorOf(program);
      if (program?.exe != null && editor !== undefined) {
        launch(program.exe, editor.file(path, line, folder), true, nothing);
      }
    },
    print: (text) => {
      const paper = feed;
      if (paper !== null) {
        written = written.then(() => appendFile(paper, text.replace(/\r?\n/gu, "\r\n"), "utf8")).catch(() => undefined);
      }
    },
    show: async (at, name, computer) => {
      const page = /^https?:\/\//iu.test(at);
      const program = programNamed(computer, name);
      if (!page && program === null && starts.has(extname(at).toLowerCase())) {
        return `${basename(at)} is something that runs, so VENOM does not open it that way. Name the program that shows it.`;
      }
      if (program?.exe != null) {
        const editor = page ? undefined : editorOf(program);
        launch(program.exe, editor === undefined ? [at] : editor.file(at, 1, project ?? win32.dirname(at)), true, nothing);
        return `Opened it in ${program.name}, in front of her.`;
      }
      if (page) {
        openPage(at);
        return "Opened it in her browser, in front of her.";
      }
      const trouble = await openPath(at);
      return trouble === "" ? "Opened it in her usual program, in front of her." : `It could not be opened: ${trouble}`;
    },
    end: () => {
      terminal?.stop();
      terminal = null;
      feed = null;
    },
  };
}
