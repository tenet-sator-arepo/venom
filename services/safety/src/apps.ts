import type { AllowedApp, Observation, ScreenKey, ScreenMove } from "@venom/contracts";

interface GuardedApp {
  readonly name: string;
  readonly kind: AllowedApp | null;
  readonly processes: readonly string[];
  readonly names: readonly string[];
}

const guardedApps: readonly GuardedApp[] = [
  { name: "VS Code", kind: "code_editor", processes: ["code", "code - insiders", "vscodium"], names: ["vs code", "vscode", "visual studio code", "vscodium"] },
  { name: "Visual Studio", kind: "code_editor", processes: ["devenv"], names: ["visual studio"] },
  { name: "Cursor", kind: "code_editor", processes: ["cursor"], names: ["cursor"] },
  { name: "Windsurf", kind: "code_editor", processes: ["windsurf"], names: ["windsurf"] },
  { name: "Zed", kind: "code_editor", processes: ["zed"], names: ["zed"] },
  { name: "Sublime Text", kind: "code_editor", processes: ["sublime_text"], names: ["sublime", "sublime text"] },
  {
    name: "this code editor",
    kind: "code_editor",
    processes: ["idea64", "pycharm64", "webstorm64", "rider64", "clion64", "goland64", "phpstorm64", "rubymine64", "datagrip64", "studio64"],
    names: ["intellij", "pycharm", "webstorm", "rider", "clion", "goland", "phpstorm", "rubymine", "datagrip", "android studio"],
  },
  {
    name: "the terminal",
    kind: "terminal",
    processes: ["windowsterminal", "openconsole", "conhost", "cmd", "powershell", "pwsh", "powershell_ise", "wsl", "bash", "mintty", "alacritty", "wezterm-gui", "warp"],
    names: ["terminal", "windows terminal", "powershell", "command prompt", "cmd", "wsl"],
  },
  { name: "the Claude app", kind: "ai_chat", processes: ["claude"], names: ["claude"] },
  { name: "ChatGPT", kind: "ai_chat", processes: ["chatgpt"], names: ["chatgpt"] },
  { name: "Copilot", kind: "ai_chat", processes: ["copilot", "m365copilot"], names: ["copilot"] },
  { name: "Perplexity", kind: "ai_chat", processes: ["perplexity"], names: ["perplexity"] },
  { name: "VENOM itself", kind: null, processes: ["venom", "electron"], names: [] },
];

const freeKeys: ReadonlySet<ScreenKey> = new Set(["win", "win+d", "alt+tab"]);

function plain(words: string): string {
  return words.toLowerCase().replace(/\.exe$/, "").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

function byProcess(app: string): GuardedApp | null {
  const process = app.toLowerCase().replace(/\.exe$/, "").trim();
  return guardedApps.find((guarded) => guarded.processes.includes(process)) ?? null;
}

function byName(app: string): GuardedApp | null {
  return byProcess(app) ?? guardedApps.find((guarded) => guarded.names.some((name) => plain(app) === plain(name))) ?? null;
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
  return `I keep my hands off ${app} unless you tell me I can use it, so I did not touch it.`;
}

export function handsOff(move: ScreenMove, seen: Pick<Observation, "app" | "open">, allowed: ReadonlySet<AllowedApp>): string | null {
  const guarded = reached(move, seen);
  return guarded === null || (guarded.kind !== null && allowed.has(guarded.kind)) ? null : handsOffWords(guarded.name);
}
