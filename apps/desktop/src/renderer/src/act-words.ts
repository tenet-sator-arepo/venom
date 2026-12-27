import { moveLabel, type TaskMove } from "@venom/contracts";
import type { Vision } from "../../shared/bridge.ts";

export interface Act {
  readonly state: "looking" | "thinking" | "moving";
  readonly verb: string;
  readonly what: string | null;
  readonly reading: boolean;
}

const short = (text: string, limit = 34): string => (text.length <= limit ? text : `${text.slice(0, limit - 3).trimEnd()}...`);

export function placeName(place: string): string {
  if (/^https?:\/\//iu.test(place) && URL.canParse(place)) {
    return new URL(place).host.replace(/^www\./u, "");
  }
  return place.split(/[\\/]/u).findLast((part) => part !== "") ?? place;
}

function making(move: TaskMove, vision: Vision | null): Pick<Act, "verb" | "what"> {
  const made = move.move;
  const label = vision?.kind === "screen" ? vision.label : null;
  switch (made.name) {
    case "click":
      return { verb: "Clicking", what: label };
    case "type":
      return { verb: "Typing", what: moveLabel(move) };
    case "key":
      return { verb: "Pressing", what: moveLabel(move) };
    case "shortcut":
      return { verb: "Pressing", what: moveLabel(move) };
    case "draw":
      return { verb: made.path.length > 1 ? "Drawing" : "Clicking", what: null };
    case "scroll":
      return { verb: moveLabel(move).replace("Scroll", "Scrolling"), what: null };
    case "open":
      return { verb: "Opening", what: made.open === null ? made.app : placeName(made.open) };
    case "pause":
      return { verb: "Waiting for the screen", what: null };
    case "read":
      return { verb: "Reading", what: placeName(made.file) };
    case "run":
      return { verb: "Running a command", what: null };
    case "secret":
      return { verb: "Filling in", what: moveLabel(move) };
  }
}

export function actOf(last: TaskMove | null, vision: Vision | null): Act {
  if (last?.status === "running") {
    const { verb, what } = making(last, vision);
    return { state: "moving", verb, what: what === null ? null : short(what), reading: last.move.name === "read" };
  }
  if (last?.status === "done" && last.move.name === "read") {
    return { state: "thinking", verb: "Thinking about", what: short(placeName(last.move.file)), reading: true };
  }
  return vision === null ? { state: "looking", verb: "Looking at your screen", what: null, reading: false } : { state: "thinking", verb: "Thinking", what: null, reading: false };
}

export function workedFor(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
