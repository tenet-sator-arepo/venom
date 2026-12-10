import type { Observation, ScreenKey, ScreenMove } from "@venom/contracts";

interface GuardedApp {
  readonly name: string;
  readonly processes: readonly string[];
  readonly said: readonly string[];
}

const guardedApps: readonly GuardedApp[] = [
  { name: "VS Code", processes: ["code", "code - insiders", "vscodium"], said: ["vs code", "vscode", "visual studio code", "vscodium"] },
  { name: "Visual Studio", processes: ["devenv"], said: ["visual studio"] },
  { name: "Cursor", processes: ["cursor"], said: ["cursor app", "cursor editor", "cursor ide"] },
  { name: "Windsurf", processes: ["windsurf"], said: ["windsurf"] },
  { name: "Zed", processes: ["zed"], said: ["zed app", "zed editor"] },
  { name: "Sublime Text", processes: ["sublime_text"], said: ["sublime", "sublime text"] },
  {
    name: "this code editor",
    processes: ["idea64", "pycharm64", "webstorm64", "rider64", "clion64", "goland64", "phpstorm64", "rubymine64", "datagrip64", "studio64"],
    said: ["intellij", "pycharm", "webstorm", "rider", "clion", "goland", "phpstorm", "rubymine", "datagrip", "android studio"],
  },
  {
    name: "the terminal",
    processes: ["windowsterminal", "openconsole", "conhost", "cmd", "powershell", "pwsh", "powershell_ise", "wsl", "bash", "mintty", "alacritty", "wezterm-gui", "warp"],
    said: ["terminal", "powershell", "command prompt", "cmd", "wsl"],
  },
  { name: "the Claude app", processes: ["claude"], said: ["claude"] },
  { name: "ChatGPT", processes: ["chatgpt"], said: ["chatgpt", "chat gpt"] },
  { name: "Copilot", processes: ["copilot", "m365copilot"], said: ["copilot"] },
  { name: "Perplexity", processes: ["perplexity"], said: ["perplexity"] },
  { name: "VENOM itself", processes: ["venom", "electron"], said: [] },
];

const freeKeys: ReadonlySet<ScreenKey> = new Set(["win", "win+d", "alt+tab"]);

function plain(words: string): string {
  return words.toLowerCase().replace(/\.exe$/, "").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

function mentions(words: string, phrase: string): boolean {
  return ` ${plain(words)} `.includes(` ${plain(phrase)} `);
}

function byProcess(app: string): GuardedApp | null {
  const process = app.toLowerCase().replace(/\.exe$/, "").trim();
  return guardedApps.find((guarded) => guarded.processes.includes(process)) ?? null;
}

function byName(app: string): GuardedApp | null {
  return byProcess(app) ?? guardedApps.find((guarded) => guarded.said.some((phrase) => plain(app) === plain(phrase))) ?? null;
}

function named(guarded: GuardedApp, said: readonly string[]): boolean {
  return guarded.said.some((phrase) => said.some((words) => mentions(words, phrase)));
}

function reached(move: ScreenMove, seen: Pick<Observation, "app" | "open">): GuardedApp | null {
  switch (move.name) {
    case "click":
    case "type":
      return byProcess(seen.app);
    case "key":
      return freeKeys.has(move.key) ? null : byProcess(seen.app);
    case "open": {
      const window = move.window === null ? undefined : seen.open.find(({ number }) => number === move.window);
      return (window === undefined ? null : byProcess(window.app)) ?? byName(move.app);
    }
    case "read":
    case "scroll":
    case "pause":
      return null;
  }
}

export function handsOffWords(app: string): string {
  return `I keep my hands off ${app} unless you ask for it by name, so I did not touch it.`;
}

export function handsOff(move: ScreenMove, seen: Pick<Observation, "app" | "open">, said: readonly string[]): string | null {
  const guarded = reached(move, seen);
  return guarded === null || named(guarded, said) ? null : handsOffWords(guarded.name);
}
