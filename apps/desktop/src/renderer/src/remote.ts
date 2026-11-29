import { screenLimits, type RemoteAction, type RemoteSpot, type ScreenKey, type Task, type TaskMove } from "@venom/contracts";
import type { Pointing } from "../../shared/bridge.ts";

export type { RemoteAction, RemoteSpot } from "@venom/contracts";

export interface RemoteControl {
  readonly ready: boolean;
  readonly on: boolean;
  readonly paused: boolean;
  toggle(): void;
  send(action: RemoteAction): void;
  resume(): void;
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Glide {
  readonly dx: number;
  readonly dy: number;
}

export const remoteKeys: readonly { readonly key: ScreenKey; readonly label: string }[] = [
  { key: "escape", label: "Esc" },
  { key: "tab", label: "Tab" },
  { key: "backspace", label: "⌫" },
  { key: "enter", label: "Enter" },
];

export const pad = { slop: 8, tapMs: 260, pairMs: 360, reach: 420, slow: 0.45, fast: 3.2, boost: 1.5, scrollPx: 34 } as const;

export const pointerMs = 50;

export const closeUp = 2.5;

export const typedMark = "​";

export interface Typed {
  readonly erase: number;
  readonly add: string;
}

export function pictureBox(element: Box, videoWidth: number, videoHeight: number): Box {
  if (videoWidth <= 0 || videoHeight <= 0 || element.width <= 0 || element.height <= 0) {
    return element;
  }
  const scale = Math.min(element.width / videoWidth, element.height / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return { left: element.left + (element.width - width) / 2, top: element.top + (element.height - height) / 2, width, height };
}

export function spotIn(box: Box, clientX: number, clientY: number): RemoteSpot | null {
  const x = (clientX - box.left) / box.width;
  const y = (clientY - box.top) / box.height;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
    return null;
  }
  return { x: Math.round(x * 10_000) / 10_000, y: Math.round(y * 10_000) / 10_000 };
}

function nudge(share: number): number {
  return Math.min(1, Math.max(-1, share));
}

export function glide(dx: number, dy: number, ms: number, ratio: number): Glide {
  const gain = Math.min(pad.fast, pad.slow + (Math.hypot(dx, dy) / Math.max(1, ms)) * pad.boost);
  const across = (dx / pad.reach) * gain;
  const down = (dy / pad.reach) * gain * (Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9);
  return { dx: nudge(Math.round(across * 100_000) / 100_000), dy: nudge(Math.round(down * 100_000) / 100_000) };
}

export function typedDiff(before: string, after: string): Typed {
  const limit = Math.min(before.length, after.length);
  let same = 0;
  while (same < limit && before[same] === after[same]) {
    same += 1;
  }
  return { erase: [...before.slice(same)].length, add: after.slice(same) };
}

export function followView(spot: RemoteSpot, scale: number, width: number, height: number, videoWidth: number, videoHeight: number): { readonly x: number; readonly y: number } {
  if (scale <= 1 || width <= 0 || height <= 0) {
    return { x: 0, y: 0 };
  }
  const box = pictureBox({ left: 0, top: 0, width, height }, videoWidth, videoHeight);
  const x = Math.min(0, Math.max(width - width * scale, width / 2 - (box.left + spot.x * box.width) * scale));
  const y = Math.min(0, Math.max(height - height * scale, height / 2 - (box.top + spot.y * box.height) * scale));
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

function spotOf(value: unknown): RemoteSpot | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { x, y } = value as { readonly x?: unknown; readonly y?: unknown };
  return typeof x === "number" && typeof y === "number" && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

export function readPointer(data: unknown): Pointing | null {
  if (typeof data !== "string") {
    return null;
  }
  try {
    const value: unknown = JSON.parse(data);
    const spot = spotOf(value);
    return spot === null ? null : { ...spot, caret: spotOf((value as { readonly caret?: unknown }).caret) };
  } catch {
    return null;
  }
}

export class RemoteQueue {
  readonly #deliver: (action: RemoteAction) => Promise<unknown>;
  #waiting: RemoteAction[] = [];
  #busy = false;

  constructor(deliver: (action: RemoteAction) => Promise<unknown>) {
    this.#deliver = deliver;
  }

  get waiting(): readonly RemoteAction[] {
    return this.#waiting;
  }

  push(action: RemoteAction): void {
    const last = this.#waiting.at(-1);
    if (action.kind === "move" && last?.kind === "move") {
      this.#waiting[this.#waiting.length - 1] = { kind: "move", dx: nudge(last.dx + action.dx), dy: nudge(last.dy + action.dy) };
    } else if (action.kind === "type" && last?.kind === "type" && last.text.length + action.text.length <= screenLimits.typedText) {
      this.#waiting[this.#waiting.length - 1] = { kind: "type", text: last.text + action.text };
    } else {
      this.#waiting.push(action);
    }
    void this.#pump();
  }

  clear(): void {
    this.#waiting = [];
  }

  async #pump(): Promise<void> {
    if (this.#busy) {
      return;
    }
    this.#busy = true;
    try {
      for (let next = this.#waiting.shift(); next !== undefined; next = this.#waiting.shift()) {
        await this.#deliver(next).catch(() => undefined);
      }
    } finally {
      this.#busy = false;
    }
  }
}

export function heldFor(job: Task | null, moves: readonly TaskMove[], deviceId: string | null): boolean {
  return job !== null && deviceId !== null && job.kind === "goal" && job.status === "awaiting_confirmation" && job.target_device_id === deviceId && moves.at(-1)?.status !== "asking";
}
