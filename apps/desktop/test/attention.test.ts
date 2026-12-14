import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GatewayEvent, Task } from "@venom/contracts";
import { Attention } from "../src/main/attention.ts";

interface Desk {
  idle: number;
  focused: boolean;
  readonly told: string[];
  readonly attention: Attention;
}

function desk(): Desk {
  const told: string[] = [];
  const state = { idle: 30, focused: false, told };
  const attention = new Attention({
    idleSeconds: () => state.idle,
    ownFocused: () => state.focused,
    interrupted: (taskId) => told.push(taskId),
    everyMs: 100,
    graceMs: 1500,
    activeMs: 10_000,
    handoffMs: 5000,
  });
  return Object.assign(state, { attention });
}

describe("noticing her hand on the mouse or keyboard while VENOM works", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stops watching the moment the job ends, even while she keeps using the computer", () => {
    const state = desk();
    state.attention.started("job", false);
    state.attention.finished("job", false);
    state.idle = 0;
    vi.advanceTimersByTime(2000);
    expect(state.told).toEqual(["job"]);
    state.attention.follow({ type: "task", task: { id: "job", status: "completed" } as Task } as GatewayEvent);
    vi.advanceTimersByTime(60_000);
    expect(state.told).toEqual(["job"]);
  });

  it("tells the cloud once when she uses the computer between VENOM's moves", () => {
    const state = desk();
    state.attention.started("job", false);
    state.attention.finished("job", false);
    vi.advanceTimersByTime(2000);
    expect(state.told).toEqual([]);
    state.idle = 0;
    vi.advanceTimersByTime(300);
    expect(state.told).toEqual(["job"]);
    vi.advanceTimersByTime(3000);
    expect(state.told).toEqual(["job"]);
    state.attention.stop();
  });

  it("keeps telling the cloud now and then while she is still using the computer, and stays awake for it", () => {
    const state = desk();
    state.attention.started("job", false);
    vi.advanceTimersByTime(2000);
    state.idle = 0;
    vi.advanceTimersByTime(200);
    expect(state.told).toEqual(["job"]);
    vi.advanceTimersByTime(4000);
    expect(state.told).toEqual(["job", "job"]);
    vi.advanceTimersByTime(12_000);
    expect(state.told.length).toBeGreaterThanOrEqual(5);
    state.idle = 30;
    vi.advanceTimersByTime(20_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not mistake VENOM's own clicks and typing for her hand", () => {
    const state = desk();
    state.attention.started("job", false);
    vi.advanceTimersByTime(2000);
    state.attention.started("job", true);
    state.idle = 0;
    vi.advanceTimersByTime(1000);
    state.attention.finished("job", true);
    vi.advanceTimersByTime(1000);
    expect(state.told).toEqual([]);
    state.idle = 1;
    vi.advanceTimersByTime(1000);
    expect(state.told).toEqual([]);
    state.attention.stop();
  });

  it("ignores her typing in VENOM's own window, such as guidance in the chat", () => {
    const state = desk();
    state.attention.started("job", false);
    vi.advanceTimersByTime(2000);
    state.focused = true;
    state.idle = 0;
    vi.advanceTimersByTime(1000);
    expect(state.told).toEqual([]);
    state.attention.stop();
  });

  it("gives her hand a moment to come back after she answers VENOM in its own window", () => {
    const state = desk();
    state.focused = true;
    state.attention.started("job", true);
    state.focused = false;
    vi.advanceTimersByTime(1000);
    state.attention.finished("job", true);
    state.idle = 0;
    vi.advanceTimersByTime(3000);
    expect(state.told).toEqual([]);
    vi.advanceTimersByTime(1500);
    expect(state.told).toEqual(["job"]);
    state.attention.stop();
  });

  it("watches again after she says continue, and stops watching when the job goes quiet", () => {
    const state = desk();
    state.attention.started("job", false);
    vi.advanceTimersByTime(2000);
    state.idle = 0;
    vi.advanceTimersByTime(200);
    expect(state.told).toEqual(["job"]);
    state.attention.started("job", false);
    vi.advanceTimersByTime(1000);
    expect(state.told).toEqual(["job"]);
    vi.advanceTimersByTime(1000);
    expect(state.told).toEqual(["job", "job"]);
    state.idle = 30;
    vi.advanceTimersByTime(20_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
