import type { Device, Task, TaskMove } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { controllerWords } from "../src/renderer/src/live-screen.ts";
import { followView, glide, heldFor, pad, pictureBox, readPointer, RemoteQueue, spotIn, typedDiff, type RemoteAction } from "../src/renderer/src/remote.ts";

const laptop = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02";

const job: Task = {
  id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e60",
  account_id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01",
  origin_device_id: laptop,
  target_device_id: laptop,
  request_text: "Write a shopping list in Notepad",
  kind: "goal",
  plan: [],
  status: "awaiting_confirmation",
  progress: { done: 0, counted: 0, skipped: 0, ignored: 0, total: 0, percent: 0 },
  moves: 1,
  result: null,
  checklist: [],
  asking: null,
  title: null,
  brief: null,
  by_heart: 0,
  direct: false,
  spoken: false,
  job: false,
  created_at: "2026-11-28T10:00:00.000Z",
  updated_at: "2026-11-28T10:00:05.000Z",
};

function move(status: TaskMove["status"]): TaskMove {
  return {
    id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e71",
    task_id: job.id,
    number: 1,
    intent: "Wait for Notepad",
    seen: "Notepad is opening.",
    move: { name: "pause", seconds: 1 },
    effects: [],
    status,
    detail: null,
    created_at: "2026-11-28T10:00:01.000Z",
    finished_at: null,
  };
}

describe("Remote: turning her touch into a spot on the computer", () => {
  it("finds the picture inside a letterboxed video and turns a touch into a share of the screen", () => {
    const box = pictureBox({ left: 0, top: 0, width: 400, height: 400 }, 1920, 1080);
    expect(box).toEqual({ left: 0, top: 87.5, width: 400, height: 225 });
    expect(spotIn(box, 200, 200)).toEqual({ x: 0.5, y: 0.5 });
    expect(spotIn(box, 100, 143.75)).toEqual({ x: 0.25, y: 0.25 });
    expect(spotIn(box, 200, 40)).toBeNull();
    expect(pictureBox({ left: 5, top: 5, width: 300, height: 200 }, 0, 0)).toEqual({ left: 5, top: 5, width: 300, height: 200 });
  });

  it("turns a slow finger into a small careful move and a quick swipe into a long one, the same on both axes", () => {
    const careful = glide(42, 0, 100, 16 / 9);
    expect(careful.dx).toBeCloseTo((42 / pad.reach) * (pad.slow + 0.42 * pad.boost), 5);
    expect(careful.dy).toBe(0);
    const quick = glide(42, 0, 10, 16 / 9);
    expect(quick.dx).toBeCloseTo((42 / pad.reach) * pad.fast, 5);
    const square = glide(30, 30, 100, 16 / 9);
    expect(square.dy / square.dx).toBeCloseTo(16 / 9, 3);
    expect(glide(-9000, 9000, 1, 16 / 9)).toEqual({ dx: -1, dy: 1 });
    expect(glide(0, 21, 100, Number.NaN).dy).toBeCloseTo(glide(0, 21, 100, 16 / 9).dy, 5);
  });

  it("sends her touches one at a time, folds waiting slides together, and keeps every tap in its place", async () => {
    const sent: RemoteAction[] = [];
    let release: () => void = () => undefined;
    const queue = new RemoteQueue(async (action) => {
      sent.push(action);
      if (sent.length === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    });
    queue.push({ kind: "move", dx: 0.1, dy: 0 });
    queue.push({ kind: "move", dx: 0.2, dy: 0.1 });
    queue.push({ kind: "move", dx: 0.3, dy: -0.4 });
    queue.push({ kind: "click" });
    queue.push({ kind: "move", dx: 0.9, dy: 0 });
    queue.push({ kind: "move", dx: 0.9, dy: 0 });
    expect(queue.waiting).toHaveLength(3);
    release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent).toHaveLength(4);
    expect(sent[1]).toMatchObject({ kind: "move", dy: expect.closeTo(-0.3, 5) });
    expect((sent[1] as { dx: number }).dx).toBeCloseTo(0.5, 5);
    expect(sent.slice(2)).toEqual([{ kind: "click" }, { kind: "move", dx: 1, dy: 0 }]);
  });

  it("joins her letters into one typing while the computer is busy, and keeps keys between them", async () => {
    const sent: RemoteAction[] = [];
    let release: () => void = () => undefined;
    const queue = new RemoteQueue(async (action) => {
      sent.push(action);
      if (sent.length === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    });
    for (const letter of ["h", "e", "l", "l", "o", " ", "w"]) {
      queue.push({ kind: "type", text: letter });
    }
    queue.push({ kind: "key", key: "backspace" });
    queue.push({ kind: "type", text: "W" });
    release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent).toEqual([
      { kind: "type", text: "h" },
      { kind: "type", text: "ello w" },
      { kind: "key", key: "backspace" },
      { kind: "type", text: "W" },
    ]);
  });

  it("finds what her phone keyboard added or took away, even when it changes a whole word", () => {
    expect(typedDiff("​hel", "​hello")).toEqual({ erase: 0, add: "lo" });
    expect(typedDiff("​hello", "​hell")).toEqual({ erase: 1, add: "" });
    expect(typedDiff("​teh", "​the ")).toEqual({ erase: 2, add: "he " });
    expect(typedDiff("​", "")).toEqual({ erase: 1, add: "" });
    expect(typedDiff("​ok", "​ok 👍")).toEqual({ erase: 0, add: " 👍" });
  });

  it("comes close to the pointer and keeps the picture filling the stage at the edges", () => {
    expect(followView({ x: 0.5, y: 0.5 }, 1, 320, 180, 1920, 1080)).toEqual({ x: 0, y: 0 });
    expect(followView({ x: 0.5, y: 0.5 }, 2.5, 320, 180, 1920, 1080)).toEqual({ x: -240, y: -135 });
    expect(followView({ x: 0, y: 0 }, 2.5, 320, 180, 1920, 1080)).toEqual({ x: 0, y: 0 });
    expect(followView({ x: 1, y: 1 }, 2.5, 320, 180, 1920, 1080)).toEqual({ x: -480, y: -270 });
    expect(followView({ x: 0.5, y: 0.5 }, 2, 320, 180, 1920, 1200).x).toBe(-160);
  });

  it("reads where the computer's pointer is, and ignores anything else on the line", () => {
    expect(readPointer(JSON.stringify({ x: 0.25, y: 0.75 }))).toEqual({ x: 0.25, y: 0.75, caret: null });
    expect(readPointer(JSON.stringify({ x: 0.25, y: 0.75, caret: { x: 0.4, y: 0.3 } }))).toEqual({ x: 0.25, y: 0.75, caret: { x: 0.4, y: 0.3 } });
    expect(readPointer(JSON.stringify({ x: 0.25, y: 0.75, caret: { x: 3, y: 0.3 } }))).toEqual({ x: 0.25, y: 0.75, caret: null });
    expect(readPointer("null")).toBeNull();
    expect(readPointer(JSON.stringify({ x: 2, y: 0.5 }))).toBeNull();
    expect(readPointer("{oops")).toBeNull();
    expect(readPointer(new ArrayBuffer(4))).toBeNull();
  });

  it("offers Carry on only while VENOM's job on that computer waits for her, and not while it asks a question", () => {
    expect(heldFor(job, [move("done")], laptop)).toBe(true);
    expect(heldFor(job, [move("asking")], laptop)).toBe(false);
    expect(heldFor({ ...job, status: "running" }, [], laptop)).toBe(false);
    expect(heldFor(job, [], "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e09")).toBe(false);
    expect(heldFor(null, [], laptop)).toBe(false);
  });

  it("names the device in control on the computer", () => {
    expect(controllerWords([])).toBeNull();
    expect(controllerWords([{ name: "Android phone (SM-G950U1)" } as Device])).toBe("Controlled from Android phone (SM-G950U1)");
  });
});
