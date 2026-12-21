import { describe, expect, it } from "vitest";
import { ComprehendFile, Comprehension, comprehendLimits } from "../src/index.ts";

const understood = {
  goal: "You want one page on the wallet.",
  steps: ["Read it all."],
  deliverable: "A page",
  sure: 70,
  files: [{ name: "wallet.pdf", about: "How the wallet pays.", points: [] as string[], sections: [] }],
  open: [],
  reply: null,
};

const withPoints = (count: number) => ({ ...understood, files: [{ ...understood.files[0], points: Array.from({ length: count }, (_, index) => `Point ${index + 1}`) }] });

describe("what VENOM understood", () => {
  it(`takes up to ${comprehendLimits.points} points for a file, so a chatty answer is not thrown away`, () => {
    expect(Comprehension.safeParse(withPoints(10)).success).toBe(true);
    expect(Comprehension.safeParse(withPoints(comprehendLimits.points)).success).toBe(true);
    expect(Comprehension.safeParse(withPoints(comprehendLimits.points + 1)).success).toBe(false);
  });

  it(`carries up to ${comprehendLimits.pictures} pictures for one file, and none by default`, () => {
    const video = { name: "demo.mp4", kind: "video", parts: "a video", text: "" };
    expect(ComprehendFile.parse(video).pictures).toEqual([]);
    expect(ComprehendFile.safeParse({ ...video, pictures: Array.from({ length: comprehendLimits.pictures }, () => "ZnJhbWU=") }).success).toBe(true);
    expect(ComprehendFile.safeParse({ ...video, pictures: Array.from({ length: comprehendLimits.pictures + 1 }, () => "ZnJhbWU=") }).success).toBe(false);
  });
});
