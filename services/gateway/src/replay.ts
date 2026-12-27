import type { MakeMove, MoveTarget, NextMove, Observation, ScreenMark, ScreenMove } from "@venom/contracts";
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
  const number = "mark" in move ? move.mark : null;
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
    case "shortcut":
      return sameWindow(target, seen) ? move : null;
    case "draw":
      return null;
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

const alike = 0.9;
const nudged = 12;

function faces(seen: Observation): Map<string, number> {
  const found = new Map<string, number>();
  for (const { kind, name, editable } of seen.marks) {
    const face = `${kind} ${editable} ${name.trim()}`;
    found.set(face, (found.get(face) ?? 0) + 1);
  }
  return found;
}

export function sameScreen(before: Observation, now: Observation): boolean {
  if (before.app !== now.app || before.window !== now.window || before.marks.length === 0) {
    return false;
  }
  const was = faces(before);
  const shared = [...faces(now)].reduce((sum, [face, count]) => sum + Math.min(count, was.get(face) ?? 0), 0);
  return shared >= alike * Math.max(before.marks.length, now.marks.length);
}

export function carriedOver(chosen: NextMove, before: Observation, now: Observation): NextMove | null {
  if (!sameScreen(before, now)) {
    return null;
  }
  const { next } = chosen;
  if (next.kind !== "move" || !("mark" in next.move) || next.move.mark === null) {
    return chosen;
  }
  const [was, is] = [before.marks[next.move.mark - 1], now.marks[next.move.mark - 1]];
  if (was !== undefined && is !== undefined && was.kind === is.kind && was.name === is.name && Math.abs(was.box.x - is.box.x) + Math.abs(was.box.y - is.box.y) <= nudged) {
    return chosen;
  }
  const known = knownMove({ number: 1, said: next.intent, note: null, move: next.move, effects: next.effects, target: targetOf(next.move, before) }, now);
  return known === null ? null : { ...chosen, next: { ...next, move: known.move } };
}
