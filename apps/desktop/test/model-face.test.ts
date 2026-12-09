import { describe, expect, it } from "vitest";
import { modelFace } from "../src/renderer/src/model-face.ts";

describe("the name and maker shown for a model on the scoreboard", () => {
  it("turns the model id into a name a person would write", () => {
    expect(modelFace("anthropic/claude-haiku-5.5")).toEqual({ name: "Claude Haiku 5.5", maker: "Anthropic" });
    expect(modelFace("openai/gpt-6-luna")).toEqual({ name: "GPT-6 Luna", maker: "OpenAI" });
    expect(modelFace("google/gemini-2.5-flash-lite")).toEqual({ name: "Gemini 2.5 Flash Lite", maker: "Google" });
    expect(modelFace("deepseek/deepseek-v4.1-flash")).toEqual({ name: "DeepSeek V4.1 Flash", maker: "DeepSeek" });
    expect(modelFace("newlab/spark-2")).toEqual({ name: "Spark 2", maker: "Newlab" });
  });
});
