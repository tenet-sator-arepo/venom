import type { MakeMove, MoveTarget, Observation, ScreenMark, ScreenMove } from "@venom/contracts";
import type { ReplayStep } from "@venom/db";

function same(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function sameWindow(target: MoveTarget | null, seen: Observation): boolean {
  const window = target?.window ?? "";
  return window.trim() !== "" && same(window, seen.window);
}

function markFor(target: MoveTarget | null, seen: Observation): ScreenMark | null {
  const name = target?.name?.trim() ?? "";
  if (target === null || name === "") {
    return null;
  }
  if (target.window !== null && !same(target.window, seen.window)) {
    return null;
  }
  const matching = seen.marks.filter((mark) => mark.name.trim() === name && (target.kind === null || mark.kind === target.kind));
  return matching.length === 1 ? (matching[0] ?? null) : null;
}

export function targetOf(move: ScreenMove, seen: Observation): MoveTarget | null {
  if (move.name === "open" || move.name === "pause" || move.name === "read" || move.name === "run") {
    return null;
  }
  const number = move.name === "key" ? null : move.mark;
  const mark = number === null ? undefined : seen.marks[number - 1];
  return { kind: mark?.kind ?? null, name: mark?.name ?? null, window: seen.window.trim() === "" ? null : seen.window };
}

export function replayed({ move, target }: ReplayStep, seen: Observation): ScreenMove | null {
  switch (move.name) {
    case "open":
      return move.window === null ? move : null;
    case "pause":
    case "read":
    case "run":
      return move;
    case "key":
      return sameWindow(target, seen) ? move : null;
    case "click": {
      if (move.mark === null) {
        return null;
      }
      const mark = markFor(target, seen);
      return mark === null ? null : { ...move, mark: mark.id };
    }
    case "secret": {
      const mark = markFor(target, seen);
      return mark === null ? null : { ...move, mark: mark.id };
    }
    case "type":
    case "scroll": {
      if (move.mark === null) {
        return sameWindow(target, seen) ? move : null;
      }
      const mark = markFor(target, seen);
      if (mark === null || (move.name === "type" && mark.password)) {
        return null;
      }
      return { ...move, mark: mark.id };
    }
  }
}

export function focusOnly(step: ReplayStep, next: ReplayStep | undefined, seen: Observation): boolean {
  if (next === undefined || step.note !== null || next.note !== null || step.move.name !== "click" || step.move.point === null || step.move.double) {
    return false;
  }
  const typed = next.move.name === "key" || (next.move.name === "type" && next.move.mark === null);
  return typed && sameWindow(step.target, seen) && sameWindow(next.target, seen);
}

const lookAhead = 6;

function anchored({ move, target }: ReplayStep): boolean {
  const named = (target?.name?.trim() ?? "") !== "" && (target?.window?.trim() ?? "") !== "";
  return named && (move.name === "click" || move.name === "type" || move.name === "scroll") && move.mark !== null;
}

export interface Place {
  readonly at: number;
  readonly move: MakeMove;
}

export function placeOf(steps: readonly ReplayStep[], from: number, seen: Observation, onPath: boolean): Place | null {
  const end = Math.min(steps.length, from + lookAhead);
  for (let at = from; at < end; at += 1) {
    const step = steps[at];
    if (step === undefined || step.note !== null) {
      return null;
    }
    if (!anchored(step) && (at > from || !onPath)) {
      continue;
    }
    const move = knownMove(step, seen);
    if (move !== null) {
      return { at, move };
    }
  }
  return null;
}

export function knownMove(step: ReplayStep, seen: Observation): MakeMove | null {
  if (step.note !== null) {
    return null;
  }
  const move = replayed(step, seen);
  return move === null ? null : { kind: "move", intent: step.said, effects: [...step.effects], move, then: [], finish: null, rule: null };
}
