import { describe, expect, it } from "vitest";
import type { Comprehension, Task, TaskKind, TaskStatus } from "@venom/contracts";
import { placeNames, placeView } from "../src/renderer/src/places-nav.ts";
import { answerWords, canHand, clockWords, countTo, jobCard, jobCards, jobStamp, jobStatusWord, jobToCard, latestActivity, steadySure, talkToSend, talkWaiting, thinkDelay, thinkWaits, wasPasted, type JobActivity, type TalkLine } from "../src/renderer/src/jobs-view.ts";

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
    const understanding: Comprehension = { goal: "One page on the wallet.", steps: ["Read it all."], deliverable: "A page", sure: 72, files: [], open: [], reply: null, look: [], sources: [], missing: [], sureness: null };
    const card = jobToCard({ id: "j2", title: "Sum up the wallet", description: "Sum up the wallet", folder: null, files: [], notes: [], understanding, created_at: "2026-12-19T00:00:00Z" });
    expect(card.percent).toBe(72);
  });

});

describe("the job page's live reading", () => {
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
    look: [], sources: [], missing: [], sureness: null,
  };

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

describe("understanding by itself", () => {
  const job = "Make a lo-fi beat.";

  it("waits until she stops writing, and thinks soon when something new is explored", () => {
    expect(thinkDelay({ desc: job, current: job, tried: "", thinking: false, pasted: false })).toBe(thinkWaits.typing);
    expect(thinkDelay({ desc: job, current: job, tried: "", thinking: false, pasted: true })).toBe(thinkWaits.pasted);
    expect([wasPasted("", job.repeat(2)), wasPasted("Make", "Make ")]).toEqual([true, false]);
    expect(thinkDelay({ desc: job, current: `${job}\npage:a`, tried: job, thinking: false, pasted: true })).toBe(thinkWaits.sources);
    expect(thinkDelay({ desc: `${job} Slow.`, current: `${job} Slow.\npage:a`, tried: `${job}\npage:a`, thinking: false, pasted: false })).toBe(thinkWaits.typing);
  });

  it("never thinks twice about the same thing, on top of another thought, or without a job", () => {
    expect(thinkDelay({ desc: job, current: job, tried: job, thinking: false, pasted: false })).toBeNull();
    expect(thinkDelay({ desc: job, current: `${job}\npage:a`, tried: job, thinking: true, pasted: false })).toBeNull();
    expect(thinkDelay({ desc: "  ", current: "", tried: job, thinking: false, pasted: false })).toBeNull();
  });

  it("never gets less sure only because it read more, unless something new is missing", () => {
    const before: Comprehension = { goal: "A beat.", steps: ["Open BandLab."], deliverable: "A WAV file", sure: 80, files: [], open: [], reply: null, look: [], sources: [], missing: ["Which account?"], sureness: null };
    const next: Comprehension = { ...before, sure: 72 };
    expect(steadySure(before, next, true).sure).toBe(80);
    expect(steadySure(before, { ...next, missing: ["Which account?", "Which kit?"] }, true).sure).toBe(72);
    expect(steadySure(before, next, false).sure).toBe(72);
    expect(steadySure(before, { ...next, sure: 95 }, true).sure).toBe(95);
    expect(steadySure(null, next, true).sure).toBe(72);
  });

  it("counts from the old percent to the new one", () => {
    expect(countTo(40, 90, 0, 1200)).toBe(40);
    expect(countTo(40, 90, 5000, 1200)).toBe(90);
    expect(countTo(40, 90, 300, 1200)).toBeGreaterThan(40);
  });
});
