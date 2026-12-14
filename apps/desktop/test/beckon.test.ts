import { describe, expect, it } from "vitest";
import type { GatewayEvent, Task, TaskMove } from "@venom/contracts";
import { Beckon, type BeckonWindow } from "../src/main/beckon.ts";

const device = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e10";
const taskId = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e11";
const moveId = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e12";

function screen({ minimized = false, focused = false } = {}) {
  const done: string[] = [];
  const window: BeckonWindow = {
    isDestroyed: () => false,
    isMinimized: () => minimized,
    isVisible: () => true,
    isFocused: () => focused,
    minimize: () => done.push("minimize"),
    restore: () => done.push("restore"),
    show: () => done.push("show"),
    focus: () => done.push("focus"),
    moveTop: () => done.push("top"),
    setAlwaysOnTop: (flag) => done.push(flag ? "pinned" : "unpinned"),
    flashFrame: (flag) => done.push(flag ? "flash" : "still"),
  };
  return { done, beckon: new Beckon({ window: () => window, deviceId: () => device }) };
}

function task(asking: Task["asking"], target: string | null = device): GatewayEvent {
  return { type: "task", task: { id: taskId, kind: "goal", status: asking === null ? "running" : "awaiting_confirmation", target_device_id: target, asking } as Task } as GatewayEvent;
}

function move(status: TaskMove["status"]): GatewayEvent {
  return { type: "move", move: { id: moveId, task_id: taskId, status } as TaskMove, picture: null } as GatewayEvent;
}

const question = { question: "Which account, buddy?", choices: ["Work", "Home"], stuck: null, pause: null };

describe("VENOM comes to her when it needs her", () => {
  it("raises its open window above the others for a question, once, and steps back down after her answer", () => {
    const { done, beckon } = screen();
    beckon.follow(task(question));
    beckon.follow(task(question));
    expect(done).toEqual(["show", "pinned", "top", "focus", "flash"]);
    expect(beckon.held).toBe(true);
    beckon.follow(task(null));
    expect(done.slice(-3)).toEqual(["unpinned", "still", "minimize"]);
    expect(beckon.held).toBe(false);
  });

  it("leaves the main window alone while it is tucked away, because the popup asks her itself", () => {
    const { done, beckon } = screen({ minimized: true });
    beckon.follow(task(question));
    beckon.sealed(true);
    beckon.sealed(false);
    beckon.follow(task(null));
    expect(done).toEqual([]);
  });

  it("stays where it is after her answer when she was already looking at VENOM", () => {
    const { done, beckon } = screen({ focused: true });
    beckon.follow(task(question));
    beckon.follow(task(null));
    expect(done).not.toContain("minimize");
  });

  it("comes for a move her rule asks about and for the sealed card, and never for another computer's job", () => {
    const { done, beckon } = screen();
    beckon.follow(task(null, "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99"));
    beckon.follow(move("asking"));
    expect(done).toEqual([]);

    beckon.follow(task(null));
    beckon.follow(move("asking"));
    expect(done).toContain("pinned");
    beckon.sealed(true);
    beckon.follow(move("done"));
    expect(done).not.toContain("unpinned");
    beckon.sealed(false);
    expect(done.slice(-3)).toEqual(["unpinned", "still", "minimize"]);
  });
});
