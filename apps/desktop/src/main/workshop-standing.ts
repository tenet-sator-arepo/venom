import { CraftStep, TodoItem, type CraftAction, type CraftVerdict } from "@venom/contracts";
import { z } from "zod";
import type { BuildStand } from "../shared/build-view.ts";
import { actionWords } from "./workshop-choices.ts";

export const Going = z.object({
  phase: z.enum(["build", "check"]),
  round: z.number().int().min(1),
  feedback: z.string().nullable(),
  summary: z.string(),
  step: z.number().int().min(0),
  history: z.array(CraftStep),
  touching: z.array(z.string()).default([]),
  onScreen: z.boolean().default(false),
  share: z.number().min(0).max(1).default(0),
  todo: z.array(TodoItem).default([]),
  looked: z.object({ history: z.array(CraftStep), proved: z.boolean() }).nullable().default(null),
});

export type Going = z.infer<typeof Going>;
export type Marks = Readonly<Record<string, string>>;

export interface FileChange {
  readonly path: string;
  readonly how: "changed" | "missing" | "new";
}

export interface Standing {
  readonly key: string;
  readonly name: string;
}

const pieceNumber = /^\W*(\d+)\.(\d+)(?!\d)/u;
const namedFiles = 12;

export const freshGoing = (feedback: string | null): Going => ({ phase: "build", round: 1, feedback, summary: "", step: 0, history: [], touching: [], onScreen: false, share: 0, todo: [], looked: null });

export function workingOn(piece: string, todo: readonly TodoItem[]): string {
  const next = todo.findIndex((item) => !item.done);
  return next < 0 ? piece : `${next + 1} of ${todo.length}: ${todo[next]?.what ?? piece}`;
}

export function shareOf(todo: readonly TodoItem[], hands = 0): number {
  return todo.length === 0 ? hands : Math.min(1, (todo.filter((item) => item.done).length + hands) / todo.length);
}

export function changesOf(before: Marks, now: Marks): FileChange[] {
  const kept = Object.keys(before).flatMap((path): FileChange[] => (now[path] === undefined ? [{ path, how: "missing" }] : now[path] === before[path] ? [] : [{ path, how: "changed" }]));
  return [...kept, ...Object.keys(now).flatMap((path): FileChange[] => (before[path] === undefined ? [{ path, how: "new" }] : []))];
}

export function touchedBy(actions: readonly CraftAction[]): string[] {
  return actions.flatMap((action) => (action.kind === "write" || action.kind === "edit" ? [action.path.replace(/\\/gu, "/").replace(/^(?:\.\/)+/u, "")] : []));
}

export function changesTold(changes: readonly FileChange[]): string {
  const named = changes.slice(0, namedFiles).map(({ path, how }) => `${path} (${how})`);
  return `${named.join(", ")}${changes.length > named.length ? `, and ${changes.length - named.length} more` : ""}`;
}

export function unsureStep(actions: readonly CraftAction[]): string {
  const what = actions.map((action, index) => `${index + 1}. ${actionWords(action)}`).join("\n");
  return `VENOM was stopped in the middle of this step, so it is not known which of its actions were carried out. Look at what is really there before you go on, and do not simply repeat them:\n${what}`;
}

export function numberOf(key: string): string {
  return key.split(".").map((part) => Number(part) + 1).join(".");
}

export function brokenIn(verdict: CraftVerdict, finished: ReadonlySet<string>): { readonly broken: ReadonlyMap<string, string>; readonly loose: readonly string[] } {
  const broken = new Map<string, string>();
  const loose: string[] = [];
  for (const fix of verdict.passed ? [] : verdict.fixes) {
    const found = pieceNumber.exec(fix);
    const key = found === null ? "" : `${Number(found[1]) - 1}.${Number(found[2]) - 1}`;
    if (finished.has(key)) {
      broken.set(key, [broken.get(key), fix].filter(Boolean).join("\n"));
    } else {
      loose.push(fix);
    }
  }
  return { broken, loose };
}

export function standOf(spots: readonly Standing[], finished: Readonly<Record<string, string>>, going: Readonly<Record<string, Going>>, checked: string | null): BuildStand {
  const open = spots.filter((spot) => finished[spot.key] === undefined);
  const at = open.find((spot) => (going[spot.key]?.step ?? 0) > 0);
  return {
    done: spots.length - open.length,
    total: spots.length,
    at: at?.name ?? null,
    step: at === undefined ? 0 : (going[at.key]?.step ?? 0),
    next: open.find((spot) => spot !== at)?.name ?? null,
    checked,
  };
}
