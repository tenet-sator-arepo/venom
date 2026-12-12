import { describe, expect, it } from "vitest";
import { checkWords } from "../src/renderer/src/use-advisors.ts";

describe("checking a new advisor", () => {
  it("asks VENOM to open the helper where it lives and only check the sign-in", () => {
    expect(checkWords({ name: "My Claude", kind: "site", where: "claude.ai", browser: "Chrome, profile Slasher" })).toBe(
      "Open my advisor My Claude (claude.ai in Chrome, profile Slasher) and check that it opens and that I am signed in. Do not ask it anything, just tell me whether it is ready or what I need to do.",
    );
    expect(checkWords({ name: "ChatGPT", kind: "app", where: "ChatGPT", browser: null })).toContain("(the ChatGPT app on this computer)");
  });
});
