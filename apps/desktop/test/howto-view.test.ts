import type { HowTo, HowToStepKind } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { lastedWords, lookOf, onShelf, provenWords, thingOf } from "../src/renderer/src/howto-view.ts";

const howto = (name: string, more: Partial<HowTo> = {}, kinds: readonly HowToStepKind[] = ["open", "click"]): HowTo => ({
  id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e01",
  account_id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e02",
  task_id: null,
  name,
  app: null,
  learned: "job",
  pinned: false,
  applied: 0,
  worked: 0,
  seconds: null,
  steps: kinds.map((kind, index) => ({ number: index + 1, kind, label: kind, said: kind, note: null })),
  created_at: "2026-12-29T08:00:00.000Z",
  updated_at: "2026-12-29T08:00:00.000Z",
  ...more,
});

describe("how-tos as solid things", () => {
  it("shows a thing that says what the job does", () => {
    expect(["Delete trello repo", "Ovenna Android app", "Workflow hosting check", "Node.js download", "Find a folder in Downloads", "Monday report in Outlook"].map((name) => thingOf(howto(name)))).toEqual(["bin", "phone", "server", "download", "folder", "mail"]);
  });

  it("trusts the name before the app, and the last step when no word helps", () => {
    expect(thingOf(howto("Budget", { app: "Chrome" }))).toBe("sheet");
    expect(thingOf(howto("Gukora akazi", { app: "Chrome" }))).toBe("globe");
    expect(thingOf(howto("Gukora akazi", {}, ["open", "run"]))).toBe("terminal");
  });

  it("keeps the same look every time", () => {
    expect(lookOf(howto("Rename photos"))).toEqual(lookOf(howto("Rename photos", { applied: 4, worked: 4 })));
  });

  it("puts each how-to on the right shelf", () => {
    const own = howto("One", { learned: "self" });
    const taught = howto("Two", { learned: "tell", pinned: true });
    expect([own, taught].filter((one) => onShelf(one, "self"))).toEqual([own]);
    expect([own, taught].filter((one) => onShelf(one, "taught"))).toEqual([taught]);
    expect([own, taught].filter((one) => onShelf(one, "pinned"))).toEqual([taught]);
    expect([own, taught].filter((one) => onShelf(one, "all"))).toHaveLength(2);
  });

  it("says plainly how well and how long", () => {
    expect([provenWords(howto("A")), provenWords(howto("A", { applied: 3, worked: 2 }))]).toEqual(["New", "67%"]);
    expect([lastedWords(null), lastedWords(17), lastedWords(125)]).toEqual([null, "17 s", "2 min"]);
  });
});
