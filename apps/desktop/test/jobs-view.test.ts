import { describe, expect, it } from "vitest";
import type { Comprehension, Task, TaskKind, TaskStatus } from "@venom/contracts";
import { placeNames, placeView } from "../src/renderer/src/places-nav.ts";
import { answerWords, bytesWords, canHand, clockWords, insideBubbles, jobCard, jobCards, jobStamp, jobStatusWord, jobToCard, latestActivity, shortWords, talkToSend, talkWaiting, understoodPercent, type JobActivity, type ReadCard, type TalkLine } from "../src/renderer/src/jobs-view.ts";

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
    const card = jobToCard({ id: "j1", title: "Sort the wallet", description: "Sort the wallet", folder: null, files: [], notes: [], understanding: null, created_at: "2026-12-18T00:00:00Z" });
    expect(card).toEqual({ id: "j1", title: "Sort the wallet", status: "Ready", running: false, percent: 0, moves: 0 });
  });

  it("shows how sure VENOM is on a saved job it already understood", () => {
    const understanding: Comprehension = { goal: "One page on the wallet.", steps: ["Read it all."], deliverable: "A page", sure: 72, files: [], open: [], reply: null, look: [] };
    const card = jobToCard({ id: "j2", title: "Sum up the wallet", description: "Sum up the wallet", folder: null, files: [], notes: [], understanding, created_at: "2026-12-19T00:00:00Z" });
    expect(card.percent).toBe(72);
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

describe("inside VENOM's understanding", () => {
  const understood: Comprehension = {
    goal: "You want one page that sums up the wallet documentation.",
    steps: ["Read every page.", "Pull the main point of each section.", "Write one page."],
    deliverable: "A one page summary",
    sure: 82,
    files: [
      { name: "wallet.pdf", about: "How the wallet pays merchants.", points: [], sections: [] },
      { name: "fees.xlsx", about: "The fees.", points: [], sections: [] },
      { name: "logo.png", about: "The logo.", points: [], sections: [] },
    ],
    open: [{ question: "Word file or PDF?", choices: ["Word file", "PDF"] }],
    reply: null,
    look: [],
  };

  it("floats the job, two files, the plan, open questions in gold and her additions", () => {
    const bubbles = insideBubbles(understood, ["First note", "Plain words only", "No jargon"]);
    expect(bubbles.map((bubble) => [bubble.tone, bubble.text])).toEqual([
      ["neon", "The job: A one page summary"],
      ["neon", "wallet.pdf"],
      ["neon", "fees.xlsx"],
      ["neon", "My plan · 3 steps"],
      ["gold", "Still open: Word file or PDF?"],
      ["added", "Added by you: Plain words only"],
      ["added", "Added by you: No jargon"],
    ]);
    expect(insideBubbles(null, ["Plain words only"]).map((bubble) => bubble.tone)).toEqual(["added"]);
  });

  it("shortens long words for a bubble and keeps short ones whole", () => {
    expect(shortWords("one  two\nthree")).toBe("one two three");
    expect(shortWords("a".repeat(60), 10)).toBe(`${"a".repeat(9)}…`);
  });

  it("sends only real talk to the brain, newest last, and never VENOM's own error notes", () => {
    const line = (key: string, speaker: TalkLine["speaker"], local = false): TalkLine => ({ key, speaker, text: key, local });
    const talk = [line("a", "user"), line("b", "venom", true), line("c", "venom"), line("d", "user")];
    expect(talkToSend(talk)).toEqual([
      { speaker: "user", text: "a" },
      { speaker: "venom", text: "c" },
      { speaker: "user", text: "d" },
    ]);
    expect(talkToSend(talk, 2).map((said) => said.text)).toEqual(["c", "d"]);
  });

  it("knows when the job or its files changed since VENOM last understood it", () => {
    expect(jobStamp(" Sum up ", ["a.pdf"])).toBe(jobStamp("Sum up", ["a.pdf"]));
    expect(jobStamp("Sum up", ["a.pdf"])).not.toBe(jobStamp("Sum up", ["a.pdf", "b.pdf"]));
  });

  it("turns a picked choice into her answer", () => {
    expect(answerWords("Word file or PDF?", "PDF")).toBe("Word file or PDF: PDF");
  });
});
