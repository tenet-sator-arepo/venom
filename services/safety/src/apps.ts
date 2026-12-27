import type { Observation, ScreenKey, ScreenMove } from "@venom/contracts";

const ownProcesses: ReadonlySet<string> = new Set(["venom", "electron"]);

const freeKeys: ReadonlySet<ScreenKey> = new Set(["win", "win+d", "alt+tab"]);

export const ownWindowWords = "That is VENOM's own window, so I did not touch it. I carry on in the app the job needs.";

function own(app: string): boolean {
  return ownProcesses.has(app.toLowerCase().replace(/\.exe$/, "").trim());
}

function reached(move: ScreenMove, seen: Pick<Observation, "app" | "open">): boolean {
  switch (move.name) {
    case "click":
    case "type":
    case "secret":
    case "shortcut":
    case "draw":
      return own(seen.app);
    case "key":
      return !freeKeys.has(move.key) && own(seen.app);
    case "open": {
      const window = move.window === null ? undefined : seen.open.find(({ number }) => number === move.window);
      return window !== undefined && own(window.app);
    }
    case "read":
    case "run":
    case "scroll":
    case "pause":
      return false;
  }
}

export function handsOff(move: ScreenMove, seen: Pick<Observation, "app" | "open">): string | null {
  return reached(move, seen) ? ownWindowWords : null;
}
