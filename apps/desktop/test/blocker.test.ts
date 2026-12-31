import { describe, expect, it } from "vitest";
import type { Blocker, BlockerKind, GatewayEvent, Task } from "@venom/contracts";
import { BlockerController, type Checked, type FixResult } from "../src/main/blocker.ts";

const device = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e20";
const mine = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e21";
const theirs = "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e22";

function blocked(blocker: Blocker | null): GatewayEvent {
  return { type: "blocker", blocker } as GatewayEvent;
}

function task(id: string, target: string, status: Task["status"] = "running"): GatewayEvent {
  return { type: "task", task: { id, kind: "goal", status, target_device_id: target } as Task } as GatewayEvent;
}

function screen(result: FixResult = "handed", checks: Checked[] = [null], resumed = true) {
  const done: string[] = [];
  const fixed: BlockerKind[] = [];
  const asked: string[] = [];
  const controller = new BlockerController({
    create: () => ({ isDestroyed: () => false, show: () => done.push("show"), hide: () => done.push("hide") }),
    deviceId: () => device,
    fix: async (kind) => {
      fixed.push(kind);
      return result;
    },
    reload: async (taskId) => {
      asked.push(`reload ${taskId}`);
      return checks.shift() ?? null;
    },
    resume: async (taskId) => {
      asked.push(`resume ${taskId}`);
      return resumed;
    },
  });
  return { done, fixed, asked, controller };
}

describe("the blocker card", () => {
  it("shows for a job on this computer, never for another computer's job, stays away once she closes it, and comes back when she asks", async () => {
    const { done, controller } = screen();
    controller.follow(task(mine, device));
    controller.follow(task(theirs, "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99"));
    controller.follow(blocked({ kind: "credit", task_id: theirs, balance: null }));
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
    expect(controller.state).toEqual({ shown: null, held: null });
  });

  it("holds a job from the Jobs page too, and goes on with it after Reload and Resume", async () => {
    const { asked, controller } = screen("handed", [{ kind: "key", task_id: null, balance: null }, null]);
    controller.hold(mine, { kind: "key", balance: null });
    expect(controller.state.shown).toEqual({ kind: "key", stage: "ask", balance: null });
    await controller.act("reload");
    expect(controller.state.shown?.stage).toBe("still");
    await controller.act("reload");
    await controller.act("resume");
    expect(asked).toEqual([`reload ${mine}`, `reload ${mine}`, `resume ${mine}`]);
    expect(controller.state).toEqual({ shown: null, held: null });
  });

  it("hands over the page, then waits for Reload and Resume before the job carries on", async () => {
    const { fixed, asked, controller } = screen("handed", [{ kind: "credit", task_id: mine, balance: 0.4 }, null]);
    controller.follow(task(mine, device));
    controller.follow(blocked({ kind: "credit", task_id: mine, balance: 0.12 }));
    await controller.act("resume");
    expect(asked).toEqual([]);
    await controller.act("fix");
    expect(fixed).toEqual(["credit"]);
    expect(controller.state.shown).toEqual({ kind: "credit", stage: "handed", balance: 0.12 });

    await controller.act("reload");
    expect(controller.state.shown).toEqual({ kind: "credit", stage: "still", balance: 0.4 });
    await controller.act("reload");
    expect(controller.state.shown?.stage).toBe("clear");
    expect(controller.state.held).toEqual({ kind: "credit", balance: 0.12 });

    await controller.act("resume");
    expect(asked).toEqual([`reload ${mine}`, `reload ${mine}`, `resume ${mine}`]);
    expect(controller.state.shown).toBeNull();
    controller.follow(blocked(null));
    expect(controller.state).toEqual({ shown: null, held: null });
  });

  it("asks about the new problem when Reload finds a different one, and lets go when the job is gone", async () => {
    const { controller } = screen("handed", [{ kind: "credit", task_id: mine, balance: 0 }, null], false);
    controller.follow(blocked({ kind: "offline", task_id: mine, balance: null }));
    await controller.act("reload");
    expect(controller.state).toEqual({ shown: { kind: "credit", stage: "ask", balance: 0 }, held: { kind: "credit", balance: 0 } });
    await controller.act("reload");
    await controller.act("resume");
    expect(controller.state).toEqual({ shown: null, held: null });
  });

  it("stays on the question when the fix did not work, and says still when Reload cannot reach VENOM", async () => {
    const { controller } = screen("failed", ["failed"]);
    controller.follow(blocked({ kind: "offline", task_id: mine, balance: null }));
    await controller.act("fix");
    expect(controller.state.shown?.stage).toBe("ask");
    await controller.act("reload");
    expect(controller.state.shown?.stage).toBe("still");
  });
});
