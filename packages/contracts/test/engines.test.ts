import { describe, expect, it } from "vitest";
import { Engine, EngineId, EngineSpec, engines, publicEngine, rankScores, type ModelScore } from "../src/index.ts";

describe("engine catalogue", () => {
  it("has exactly one engine for every engine id", () => {
    expect(Object.keys(engines).sort()).toEqual([...EngineId.options].sort());
  });

  it.each(Object.entries(engines))("%s is a valid engine whose key matches its id", (id, engine) => {
    expect(EngineSpec.parse(engine).id).toBe(id);
  });

  it("charges nothing for free engines and something for every other engine", () => {
    for (const engine of Object.values(engines)) {
      expect(engine.typical_power === 0).toBe(engine.class === "free");
    }
  });

  it("never shows a model to devices", () => {
    const shown = publicEngine(engines.utopia);
    expect(Engine.parse(shown)).toEqual(shown);
    expect(Object.keys(shown)).not.toContain("models");
  });
});

describe("the order VENOM tries an engine's models in", () => {
  const score = (model: string, jobs: number, finished: number, seconds: number): ModelScore => ({ model, jobs, finished, moves: 5, seconds, cost_micro_usd: 600 });
  const order = (scores: readonly ModelScore[]) => rankScores(["first", "second"], scores).map(({ model }) => model);

  it("keeps the engine's own order until the results say otherwise, and lists models with no jobs yet", () => {
    expect(rankScores(["first", "second"], [])).toEqual([
      { model: "first", jobs: 0, finished: 0, moves: 0, seconds: 0, cost_micro_usd: 0 },
      { model: "second", jobs: 0, finished: 0, moves: 0, seconds: 0, cost_micro_usd: 0 },
    ]);
    expect(order([score("first", 20, 18, 40), score("second", 20, 18, 40)])).toEqual(["first", "second"]);
  });

  it("never lets a model with fewer than ten jobs go first, however well it did", () => {
    expect(order([score("first", 20, 12, 60), score("second", 9, 9, 10)])).toEqual(["first", "second"]);
    expect(order([score("first", 4, 4, 30), score("second", 10, 8, 50)])).toEqual(["second", "first"]);
  });

  it("puts a model first when it finishes clearly more often, or about as often and clearly faster", () => {
    expect(order([score("first", 20, 16, 40), score("second", 20, 18, 40)])).toEqual(["second", "first"]);
    expect(order([score("first", 20, 17, 40), score("second", 20, 18, 40)])).toEqual(["first", "second"]);
    expect(order([score("first", 20, 18, 50), score("second", 20, 18, 40)])).toEqual(["second", "first"]);
    expect(order([score("first", 20, 18, 45), score("second", 20, 18, 40)])).toEqual(["first", "second"]);
  });
});
