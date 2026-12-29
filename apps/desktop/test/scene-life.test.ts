import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isBuilt, SceneLife, type SceneClock } from "../src/renderer/src/scene-life.ts";

describe("a 3D scene that stays ready", () => {
  const frames = new Map<number, (now: number) => void>();
  let last = 0;
  const clock: SceneClock = {
    requestAnimationFrame: (draw) => {
      last += 1;
      frames.set(last, draw);
      return last;
    },
    cancelAnimationFrame: (id) => void frames.delete(id),
  };

  const picture = (): void => {
    const waiting = [...frames.values()];
    frames.clear();
    waiting.forEach((draw) => draw(0));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    frames.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("prepares once, and draws only when it is ready and in sight", () => {
    const draw = vi.fn();
    const build = vi.fn();
    let done = false;
    const life = new SceneLife(draw, clock);
    life.run(true);
    life.warm(build, () => done);
    life.warm(build, () => done);
    vi.advanceTimersByTime(100);
    picture();
    expect(build).toHaveBeenCalledTimes(1);
    expect(draw).not.toHaveBeenCalled();
    done = true;
    vi.advanceTimersByTime(100);
    picture();
    picture();
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("rests while the page is hidden and goes on when it comes back", () => {
    const draw = vi.fn();
    const life = new SceneLife(draw, clock);
    life.warm(
      () => undefined,
      () => true,
    );
    vi.advanceTimersByTime(50);
    expect(life.resting).toBe(true);
    picture();
    expect(draw).not.toHaveBeenCalled();
    life.run(true);
    picture();
    expect(life.resting).toBe(false);
    expect(draw).toHaveBeenCalledTimes(1);
    life.run(false);
    picture();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("prepares nothing after it was closed", () => {
    const build = vi.fn();
    const life = new SceneLife(() => undefined, clock);
    life.run(true);
    life.warm(build, () => true);
    life.close();
    vi.advanceTimersByTime(20_000);
    expect(build).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  it("draws in the end even when the computer never says it is ready", () => {
    const draw = vi.fn();
    const life = new SceneLife(draw, clock);
    life.run(true);
    life.warm(
      () => undefined,
      () => false,
    );
    vi.advanceTimersByTime(9000);
    picture();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("waits for every graphics program", () => {
    expect(isBuilt(null)).toBe(true);
    expect(isBuilt([{ isReady: () => true }, { isReady: () => false }])).toBe(false);
    expect(isBuilt([{ isReady: () => true }, {}])).toBe(true);
  });
});
