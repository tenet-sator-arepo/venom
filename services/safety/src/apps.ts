import type { AllowedApp, Observation, ScreenKey, ScreenMove } from "@venom/contracts";

interface GuardedApp {
  readonly name: string;
  readonly kind: AllowedApp | null;
  readonly processes: readonly string[];
  readonly names: readonly string[];
  readonly sites: readonly string[];
}

const guardedApps: readonly GuardedApp[] = [
  { name: "VS Code", kind: "code_editor", processes: ["code", "code - insiders", "vscodium"], names: ["vs code", "vscode", "visual studio code", "vscodium"], sites: [] },
  { name: "Visual Studio", kind: "code_editor", processes: ["devenv"], names: ["visual studio"], sites: [] },
  { name: "Cursor", kind: "code_editor", processes: ["cursor"], names: ["cursor"], sites: [] },
  { name: "Windsurf", kind: "code_editor", processes: ["windsurf"], names: ["windsurf"], sites: [] },
  { name: "Zed", kind: "code_editor", processes: ["zed"], names: ["zed"], sites: [] },
  { name: "Sublime Text", kind: "code_editor", processes: ["sublime_text"], names: ["sublime", "sublime text"], sites: [] },
  {
    name: "this code editor",
    kind: "code_editor",
    processes: ["idea64", "pycharm64", "webstorm64", "rider64", "clion64", "goland64", "phpstorm64", "rubymine64", "datagrip64", "studio64"],
    names: ["intellij", "pycharm", "webstorm", "rider", "clion", "goland", "phpstorm", "rubymine", "datagrip", "android studio"],
    sites: [],
  },
  {
    name: "the terminal",
    kind: "terminal",
    processes: ["windowsterminal", "openconsole", "conhost", "cmd", "powershell", "pwsh", "powershell_ise", "wsl", "bash", "mintty", "alacritty", "wezterm-gui", "warp"],
    names: ["terminal", "windows terminal", "powershell", "command prompt", "cmd", "wsl"],
    sites: [],
  },
  { name: "Claude", kind: "ai_chat", processes: ["claude"], names: ["claude"], sites: ["claude"] },
  { name: "ChatGPT", kind: "ai_chat", processes: ["chatgpt"], names: ["chatgpt"], sites: ["chatgpt"] },
  { name: "Copilot", kind: "ai_chat", processes: ["copilot", "m365copilot"], names: ["copilot"], sites: ["copilot", "microsoft copilot"] },
  { name: "Perplexity", kind: "ai_chat", processes: ["perplexity"], names: ["perplexity"], sites: ["perplexity"] },
  { name: "Gemini", kind: "ai_chat", processes: [], names: ["gemini"], sites: ["gemini", "google gemini"] },
  { name: "DeepSeek", kind: "ai_chat", processes: ["deepseek"], names: ["deepseek"], sites: ["deepseek"] },
  { name: "VENOM itself", kind: null, processes: ["venom", "electron"], names: [], sites: [] },
];

const browsers: ReadonlySet<string> = new Set(["chrome", "msedge", "brave", "firefox", "opera", "vivaldi", "arc", "chromium"]);
const browserNames: ReadonlySet<string> = new Set(["google chrome", "chrome", "chromium", "microsoft edge", "brave", "mozilla firefox", "firefox", "opera", "vivaldi", "arc"]);

const freeKeys: ReadonlySet<ScreenKey> = new Set(["win", "win+d", "alt+tab"]);

function plain(words: string): string {
  return words.toLowerCase().replace(/\.exe$/, "").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

function byProcess(app: string): GuardedApp | null {
  const process = app.toLowerCase().replace(/\.exe$/, "").trim();
  return guardedApps.find((guarded) => guarded.processes.includes(process)) ?? null;
}

function bySite(app: string, title: string): GuardedApp | null {
  if (!browsers.has(app.toLowerCase().replace(/\.exe$/, "").trim())) {
    return null;
  }
  const parts = title.split(/\s+[-|–—·]\s+/u).map((part) => plain(part).replace(/ and \d+ more pages?$/, "")).filter((part) => part !== "");
  while (parts.length > 1 && browserNames.has(parts.at(-1) ?? "")) {
    parts.pop();
  }
  const ends = parts.length > 2 ? parts.slice(-2) : parts.slice(-1);
  return guardedApps.find((guarded) => guarded.sites.some((site) => ends.includes(site))) ?? null;
}

function byWindow(app: string, title: string): GuardedApp | null {
  return byProcess(app) ?? bySite(app, title);
}

function byName(app: string): GuardedApp | null {
  return byProcess(app) ?? guardedApps.find((guarded) => guarded.names.some((name) => plain(app) === plain(name))) ?? null;
}

function reached(move: ScreenMove, seen: Pick<Observation, "app" | "window" | "open">): GuardedApp | null {
  switch (move.name) {
    case "click":
    case "type":
      return byWindow(seen.app, seen.window);
    case "key":
      return freeKeys.has(move.key) ? null : byWindow(seen.app, seen.window);
    case "open": {
      const window = move.window === null ? undefined : seen.open.find(({ number }) => number === move.window);
      return (window === undefined ? null : byWindow(window.app, window.title)) ?? byName(move.app);
    }
    case "read":
    case "run":
    case "scroll":
    case "pause":
      return null;
  }
}

export function handsOffWords(app: string): string {
  return `I keep my hands off ${app} unless you tell me I can use it, so I did not touch it.`;
}

export function handsOff(move: ScreenMove, seen: Pick<Observation, "app" | "window" | "open">, allowed: ReadonlySet<AllowedApp>): string | null {
  const guarded = reached(move, seen);
  return guarded === null || (guarded.kind !== null && allowed.has(guarded.kind)) ? null : handsOffWords(guarded.name);
}
