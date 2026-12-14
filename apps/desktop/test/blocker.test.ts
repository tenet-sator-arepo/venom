import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Blocker, BlockerKind, GatewayEvent, Task } from "@venom/contracts";
import { BlockerController, type FixResult } from "../src/main/blocker.ts";

const device = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e20";
const mine = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e21";
const theirs = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e22";

function blocked(blocker: Blocker | null): GatewayEvent {
  return { type: "blocker", blocker } as GatewayEvent;
}

function task(id: string, target: string, status: Task["status"] = "running"): GatewayEvent {
  return { type: "task", task: { id, kind: "goal", status, target_device_id: target } as Task } as GatewayEvent;
}

function screen(result: FixResult = "handed") {
  const done: string[] = [];
  const fixed: BlockerKind[] = [];
  const controller = new BlockerController({
    create: () => ({ isDestroyed: () => false, show: () => done.push("show"), hide: () => done.push("hide") }),
    deviceId: () => device,
    fix: async (kind) => {
      fixed.push(kind);
      return result;
    },
    settleMs: 1000,
  });
  return { done, fixed, controller };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the blocker card", () => {
  it("shows for a job on this computer, never for another computer's job, stays away once she closes it, and comes back when she asks", async () => {
    const { done, controller } = screen();
    controller.follow(task(mine, device));
    controller.follow(task(theirs, "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99"));
    controller.follow(blocked({ kind: "models", task_id: theirs, balance: null }));
    expect(controller.state).toEqual({ shown: null, held: null });

    controller.follow(blocked({ kind: "brain", task_id: mine, balance: null }));
    expect(controller.state).toEqual({ shown: { kind: "brain", stage: "ask", balance: null }, held: { kind: "brain", balance: null } });
    await controller.act("close");
    controller.follow(blocked({ kind: "brain", task_id: mine, balance: null }));
    expect(controller.state).toEqual({ shown: null, held: { kind: "brain", balance: null } });
    expect(done).toEqual(["show", "hide"]);

    await controller.act("show");
    expect(controller.state.shown?.stage).toBe("ask");
    controller.follow(blocked(null));
    expect(controller.state).toEqual({ shown: { kind: "brain", stage: "clear", balance: null }, held: null });
  });

  it("hands over the page or the note, says so, and steps away by itself without holding a job that already ended", async () => {
    const { done, fixed, controller } = screen("handed");
    controller.follow(task(mine, device, "failed"));
    controller.follow(blocked({ kind: "credit", task_id: mine, balance: 0.12 }));
    expect(controller.state.held).toBeNull();
    await controller.act("fix");
    expect(fixed).toEqual(["credit"]);
    expect(controller.state.shown).toEqual({ kind: "credit", stage: "handed", balance: 0.12 });
    vi.advanceTimersByTime(1000);
    expect(controller.state.shown).toBeNull();
    expect(done).toEqual(["show", "hide"]);
  });

  it("keeps fixing until the job can think again, then shows all clear and closes", async () => {
    const { controller } = screen("waiting");
    controller.follow(blocked({ kind: "offline", task_id: mine, balance: null }));
    await controller.act("fix");
    expect(controller.state.shown?.stage).toBe("fixing");
    controller.follow(blocked(null));
    expect(controller.state.shown?.stage).toBe("clear");
    vi.advanceTimersByTime(1000);
    expect(controller.state).toEqual({ shown: null, held: null });
  });

  it("asks again when the fix did not work", async () => {
    const { controller } = screen("failed");
    controller.follow(blocked({ kind: "offline", task_id: null, balance: null }));
    await controller.act("fix");
    expect(controller.state.shown?.stage).toBe("ask");
  });
});
