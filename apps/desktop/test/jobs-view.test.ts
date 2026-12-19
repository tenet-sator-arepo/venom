import { describe, expect, it } from "vitest";
import type { Task, TaskKind, TaskStatus } from "@venom/contracts";
import { placeNames, placeView } from "../src/renderer/src/places-nav.ts";
import { bytesWords, canHand, clockWords, jobCard, jobCards, jobStatusWord, jobToCard, latestActivity, talkWaiting, understoodPercent, type JobActivity, type ReadCard } from "../src/renderer/src/jobs-view.ts";

function goal(over: { readonly id: string; readonly updated_at: string; readonly title?: string | null; readonly request_text?: string; readonly status?: TaskStatus; readonly moves?: number; readonly percent?: number; readonly kind?: TaskKind }): Task {
  return {
    id: over.id,
    account_id: "a",
    origin_device_id: "d",
    target_device_id: null,
    request_text: over.request_text ?? "do a thing",
    kind: over.kind ?? "goal",
    plan: [],
    status: over.status ?? "running",
    progress: { done: 0, counted: 0, skipped: 0, ignored: 0, total: 0, percent: over.percent ?? 0 },
    moves: over.moves ?? 0,
    result: null,
    checklist: [],
    asking: null,
    title: over.title ?? null,
    brief: null,
    by_heart: 0,
    direct: false,
    spoken: false,
    created_at: over.updated_at,
    updated_at: over.updated_at,
  } as Task;
}

describe("the Jobs place in the side bar", () => {
  it("adds Jobs right after Models and nowhere else", () => {
    expect(placeNames).toEqual(["chat", "screen", "devices", "memory", "models", "jobs"]);
    expect(placeNames.indexOf("jobs")).toBe(placeNames.indexOf("models") + 1);
    expect(placeView.jobs).toEqual({ label: "Jobs", icon: "list" });
  });
});

describe("jobs as the user sees them", () => {
  it("names every status in plain words", () => {
    const words: Record<TaskStatus, string> = {
      created: "New",
      planned: "Planned",
      running: "Working",
      awaiting_confirmation: "Waiting for you",
      completed: "Done",
      failed: "Did not finish",
      cancelled: "Stopped",
      stopped: "Stopped",
    };
    for (const [status, word] of Object.entries(words)) {
      expect(jobStatusWord(status as TaskStatus)).toBe(word);
    }
  });

  it("builds a card from a job, falling back to the request when it has no title", () => {
    const card = jobCard(goal({ id: "1", updated_at: "2026-12-17T09:00:00Z", title: null, request_text: "Download the statement", status: "running", moves: 3, percent: 40 }));
    expect(card).toEqual({ id: "1", title: "Download the statement", status: "Working", running: true, percent: 40, moves: 3 });
    expect(jobCard(goal({ id: "2", updated_at: "2026-12-17T09:00:00Z", title: "Morning bank", status: "completed" })).running).toBe(false);
    expect(jobCard(goal({ id: "3", updated_at: "x", request_text: "   " })).title).toBe("Untitled job");
  });

  it("lists only goals, newest first, and keeps the list short", () => {
    const tasks = [
      goal({ id: "old", updated_at: "2026-12-10T00:00:00Z" }),
      goal({ id: "new", updated_at: "2026-12-17T00:00:00Z" }),
      goal({ id: "plan", updated_at: "2026-12-18T00:00:00Z", kind: "plan" }),
    ];
    expect(jobCards(tasks).map((card) => card.id)).toEqual(["new", "old"]);
    const many = Array.from({ length: 20 }, (_, index) => goal({ id: String(index), updated_at: `2026-12-${String(10 + (index % 18)).padStart(2, "0")}T00:00:00Z` }));
    expect(jobCards(many)).toHaveLength(8);
  });

  it("hands a job only when there are words, and waits on the microphone to talk", () => {
    expect(canHand("   ")).toBe(false);
    expect(canHand("  do it ")).toBe(true);
    expect(talkWaiting.title).toContain("microphone");
  });

  it("shows a saved job as a ready, idle card", () => {
    const card = jobToCard({ id: "j1", title: "Sort the wallet", description: "Sort the wallet", folder: null, files: [], created_at: "2026-12-18T00:00:00Z" });
    expect(card).toEqual({ id: "j1", title: "Sort the wallet", status: "Ready", running: false, percent: 0, moves: 0 });
  });

  it("says file sizes in short human words", () => {
    expect(bytesWords(512)).toBe("512 B");
    expect(bytesWords(2048)).toBe("2.0 KB");
    expect(bytesWords(1024 * 700)).toBe("700 KB");
    expect(bytesWords(1024 * 1024 * 3)).toBe("3.0 MB");
  });
});

describe("the job page's live reading", () => {
  const read = (name: string, ok: boolean): ReadCard => ({
    key: `${name}:${ok}`,
    name,
    result: ok ? { ok: true, sense: { name, kind: "doc", parts: "7 pages", snippet: "x" } } : { ok: false, reason: "locked" },
  });

  it("counts a file as understood once, and never a file it could not read", () => {
    expect(understoodPercent(0, [])).toBe(0);
    expect(understoodPercent(3, [read("a.pdf", true)])).toBe(33);
    expect(understoodPercent(2, [read("a.pdf", true), read("a.pdf", true), read("b.png", false)])).toBe(50);
    expect(understoodPercent(1, [read("a.pdf", true), read("b.pdf", true)])).toBe(100);
  });

  it("writes the clock with seconds, and keeps the newest steps with only the last one still going", () => {
    expect(clockWords(new Date(2026, 11, 18, 9, 4, 2))).toBe("09:04:02");
    const step = (key: string): JobActivity => ({ key, at: "18:04:02", text: key, state: "now" });
    const list = ["1", "2", "3", "4", "5"].reduce<readonly JobActivity[]>((sofar, key) => latestActivity(sofar, step(key)), []);
    expect(list.map((item) => item.key)).toEqual(["2", "3", "4", "5"]);
    expect(list.map((item) => item.state)).toEqual(["done", "done", "done", "now"]);
    expect(latestActivity([{ ...step("1"), state: "trouble" }], step("2"))[0]?.state).toBe("trouble");
  });
});
