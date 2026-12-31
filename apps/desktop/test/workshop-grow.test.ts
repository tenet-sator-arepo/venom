import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heardReplies, StartJob, type Blueprint, type BlueprintReply, type BlueprintRequest, type Craft, type CraftAction, type CraftReply, type CraftRequest, type MessageEvent, type Task } from "@venom/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job, TaskResult } from "../src/shared/bridge.ts";
import type { BuildView } from "../src/shared/build-view.ts";
import { noComputer } from "../src/main/workshop-computer.ts";
import { stageOf } from "../src/main/workshop-stage.ts";
import { percentWith, Workshop, type WorkshopOptions } from "../src/main/workshop.ts";
import { WorkshopFolder } from "../src/main/workshop-folder.ts";
import { factsToTell, hearing, herNotes, jobWords, screenBrief } from "../src/main/workshop-growth.ts";
import { handsOf, type HandsErrand } from "../src/main/workshop-hands.ts";
import { deafWords, earsOf, type Recorded } from "../src/main/workshop-ears.ts";
import { sightOf } from "../src/main/workshop-sight.ts";

type Ask = Omit<CraftRequest, "request_id">;
type PlanAsk = Omit<BlueprintRequest, "request_id">;
type Script = (ask: Ask) => Craft | Promise<Craft>;

const usage = { input_tokens: 1, output_tokens: 1, cost_micro_usd: 1 };
const job: Job = { id: "job-1", title: "Poster", description: "Design the concert poster.", folder: null, files: [], notes: [], links: [], understanding: null, tone: 0, last: null, created_at: "2026-12-26T08:00:00.000Z" };
const piece = (name: string) => ({ name, task: `Make ${name}`, proof: "It is seen", needs: [] });
const part = (name: string, ...pieces: string[]) => ({ name, result: "Works", pieces: pieces.map(piece) });
const plan = (more: Partial<Blueprint> = {}): Blueprint => ({ kind: "build", name: "Poster", stack: "Inkscape, A2", run: "Open poster.svg", facts: [], parts: [part("Art", "Sketch", "Colour")], needs: [], remains: [], ideas: [], drop: [], ...more });
const craft = (more: Partial<Craft> = {}): Craft => ({ say: "Working", actions: [], done: null, verdict: null, ...more });
const passed = { passed: true, found: "I looked at it.", fixes: [] };
const look = (at: string): CraftAction => ({ kind: "look", at });

let home = "";
let views: BuildView[] = [];
let asked: Ask[] = [];
let planned: PlanAsk[] = [];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "venom-grow-"));
  views = [];
  asked = [];
  planned = [];
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const honest: Script = (ask) => {
  if (ask.role === "builder") {
    return craft({ actions: [{ kind: "write", path: `${ask.piece.name}.svg`, content: "<svg/>" }], done: `${ask.piece.name} is made` });
  }
  return ask.history.length === 0 ? craft({ actions: [look(`${ask.piece.name}.svg`)] }) : craft({ verdict: passed });
};

function open(script: Script, plans: readonly Blueprint[], more: Partial<WorkshopOptions> = {}): Workshop {
  return new Workshop({
    kept: join(home, "kept"),
    projects: join(home, "projects"),
    setup: async () => ({ type: "failed", reason: "internal", detail: "none" }),
    computer: async () => noComputer,
    stage: stageOf({ place: join(home, "shown"), openPath: async () => "", openPage: () => undefined, launch: () => ({ stop: () => undefined }) }),
    plan: async (ask): Promise<BlueprintReply> => {
      planned.push(ask);
      return { type: "planned", blueprint: plans[planned.length - 1] ?? plan({ parts: [] }), model: "m", usage };
    },
    craft: async (ask): Promise<CraftReply> => {
      asked.push(ask);
      return { type: "crafted", craft: await script(ask), refused: [], model: "m", usage };
    },
    run: async (command) => ({ kind: "ran", ran: { command, output: "ok", code: 0, cut: false }, worked: true, summary: "" }),
    gather: async () => ({ texts: [], unread: [] }),
    errand: async () => ({ ok: true }),
    look: async (sight) => ({ words: `Seen as ${sight.kind}.`, pictures: ["QUJD"] }),
    hands: async () => ({ worked: true, words: "Drew it." }),
    openPage: () => undefined,
    openText: () => undefined,
    openFolder: () => undefined,
    changed: (view) => void views.push(view),
    working: () => undefined,
    waitsMs: [1, 1],
    ...more,
  });
}

const ends = async (state: BuildView["state"]): Promise<BuildView> => {
  await vi.waitFor(() => expect(views.at(-1)?.state).toBe(state), { timeout: 5000 });
  return views.at(-1) as BuildView;
};
const made = (): string[] => asked.filter((ask) => ask.role === "builder").map((ask) => ask.piece.name);

describe("adding to a job while VENOM works on it", () => {
  it("puts new words into the plan after the piece in hand, drops what they make unwanted and loses nothing finished", async () => {
    let shop: Workshop | null = null;
    const change = plan({ parts: [part("Night version", "Dark poster")], drop: ["1.1", "1.2", "9.9"], facts: [{ says: "It needs a dark version.", source: "job", quote: "a dark version" }, { says: "Invented.", source: "job", quote: "never said" }] });
    shop = open(async (ask) => {
      if (ask.role === "builder" && ask.piece.name === "Sketch") {
        await shop?.add(job, "Make a dark version, and forget the colour one");
      }
      return honest(ask);
    }, [plan(), change]);
    await shop.start(job);
    const done = await ends("done");
    expect(made()).toEqual(["Sketch", "Dark poster"]);
    expect(done).toMatchObject({ percent: 100, facts: 1, unproved: 1 });
    expect(done.parts.map(({ name, done: finished, total }) => [name, finished, total])).toEqual([["Art", 1, 1], ["Night version", 1, 1]]);
    expect(planned[1]?.adding?.words).toContain("dark version");
    expect(planned[1]?.adding?.plan).toMatch(/1\.1 \[finished\] Sketch[\s\S]*1\.2 \[not finished\] Colour/u);
    expect(asked.at(-1)?.job).toContain("the newest words win:\n- Make a dark version");
    expect(await readFile(join(done.folder, "VENOM plan.md"), "utf8")).toContain("Colour (no longer wanted)");
  });

  it("puts everything she added in the meantime into the plan with one thought", async () => {
    let shop: Workshop | null = null;
    shop = open(async (ask) => {
      if (ask.role === "builder" && ask.piece.name === "Sketch") {
        await shop?.add(job, "A dark version");
        await shop?.add(job, "A ticket");
        await shop?.add(job, "long ".repeat(399));
      }
      return honest(ask);
    }, [plan(), plan({ parts: [part("More", "Dark", "Ticket")] })]);
    await shop.start(job);
    await ends("done");
    expect(planned.slice(1).map((ask) => ask.adding?.words)).toEqual(["A dark version\n\nA ticket", "long ".repeat(399).trim()]);
    expect(made()).toEqual(["Sketch", "Colour", "Dark", "Ticket"]);
  });

  it("opens a finished job again for something new, also after a restart of VENOM", async () => {
    await open(honest, [plan()]).start(job);
    await ends("done");
    planned = [];
    asked = [];
    const later = open(honest, [plan({ parts: [part("Ticket", "Ticket")] })]);
    expect(await later.add(job, "  ")).toMatchObject({ ok: false });
    expect(await later.add(job, "Also a ticket")).toEqual({ ok: true });
    await vi.waitFor(() => expect(made()).toEqual(["Ticket"]));
    expect(await ends("done")).toMatchObject({ percent: 100 });
  });

  it("never starts a job she stopped by itself, but keeps her words for later", async () => {
    let shop: Workshop | null = null;
    shop = open((ask) => {
      if (ask.piece.name === "Colour") {
        shop?.stop();
      }
      return honest(ask);
    }, [plan(), plan({ parts: [part("Ticket", "Ticket")] })]);
    expect(await shop.add(job, "Too early")).toMatchObject({ ok: false });
    await shop.start(job);
    await ends("stopped");
    expect(await shop.add(job, "Also a ticket")).toEqual({ ok: true });
    await vi.waitFor(() => expect(views.at(-1)?.line).toContain("Kept"));
    expect(planned).toHaveLength(1);
  });

  it("keeps her words when the thinking fails, and uses them the next time", async () => {
    let broken = true;
    const shop: Workshop = open(honest, [plan(), plan(), plan({ parts: [part("Ticket", "Ticket")] })], {
      plan: async (ask) => {
        planned.push(ask);
        return ask.adding !== null && broken ? { type: "failed", reason: "internal", detail: "no" } : { type: "planned", blueprint: ask.adding === null ? plan() : plan({ parts: [part("Ticket", "Ticket")] }), model: "m", usage };
      },
    });
    await shop.start(job);
    await ends("done");
    await shop.add(job, "Also a ticket");
    expect((await ends("stopped")).trouble).toContain("did not answer several times");
    broken = false;
    await shop.start(job);
    await ends("done");
    expect(made()).toEqual(["Sketch", "Colour", "Ticket"]);
  });
});

describe("what she forgot", () => {
  it("proposes without building it, and builds it only after her yes", async () => {
    const ideas = [{ what: "A version for phones", why: "Most people see it there." }, { what: "Bleed for print", why: "The edges are cut." }];
    const shop = open(honest, [plan({ ideas }), plan({ parts: [part("Phone", "Phone")], ideas: [{ what: "bleed for print", why: "Again" }] })]);
    await shop.start(job);
    expect((await ends("done")).ideas).toEqual(ideas);
    expect(made()).toEqual(["Sketch", "Colour"]);
    expect(await shop.answer(job, "Bleed for print", false)).toEqual({ ok: true });
    expect(await shop.answer(job, "Bleed for print", true)).toMatchObject({ ok: false });
    expect(await shop.answer(job, "A version for phones", true)).toEqual({ ok: true });
    await vi.waitFor(() => expect(made()).toContain("Phone"));
    expect((await ends("done")).ideas).toEqual([]);
    expect(planned[1]?.adding?.plan).toContain("Bleed for print (she said no)");
  });
});

describe("eyes and hands in the workshop", () => {
  it("shows a picture to the very next step only, and never lets a builder finish before seeing it", async () => {
    let steps = 0;
    const shop = open((ask) => (ask.role === "builder" && steps++ === 0 ? craft({ actions: [look("screen"), look("screen")], done: "Made" }) : honest(ask)), [plan({ parts: [part("Art", "Sketch")] })]);
    await shop.start(job);
    await ends("done");
    expect(asked.map((ask) => [ask.role, ask.pictures.length])).toEqual([["builder", 0], ["builder", 2], ["checker", 0], ["checker", 1]]);
    expect(asked[1]?.history[0]?.results).toContain("2. Looked at screen. Seen as screen. Picture 2 attached to your next step shows it.");
  });

  it("does a piece inside a program with VENOM's hands and sees the screen after it, but never for the checker", async () => {
    const goals: string[] = [];
    const shop = open((ask) => {
      if (ask.history.length === 0) {
        return craft({ actions: [{ kind: "hands", goal: "Draw the hall in the plan" }] });
      }
      return ask.role === "builder" ? craft({ done: "Drawn" }) : craft({ verdict: { passed: false, found: "x", fixes: [] } });
    }, [plan({ parts: [part("Art", "Sketch")] })], {
      hands: async ({ goal }) => {
        goals.push(goal);
        return { worked: true, words: "Drew the hall." };
      },
    });
    await shop.start(job);
    await ends("done");
    expect(goals.length).toBeGreaterThan(0);
    expect(asked[1]).toMatchObject({ role: "builder", pictures: ["QUJD"] });
    expect(asked[1]?.history[0]?.results).toContain("Drew the hall. Looked at the screen.");
    expect(asked.find((ask) => ask.role === "checker" && ask.history.length === 1)?.history[0]?.results).toContain("never works on the screen");
  });

  it("never finishes a piece in the step that listens, because it does not know yet how it sounds", async () => {
    const heard: string[] = [];
    const listen: CraftAction = { kind: "listen", goal: "Is the beat steady?", seconds: 8 };
    await open((ask) => (ask.role === "builder" && ask.history.length === 0 ? craft({ actions: [listen], done: "It sounds good" }) : honest(ask)), [plan({ parts: [part("Art", "Sketch")] })], {
      listen: async ({ goal, seconds }) => {
        heard.push(`${goal} ${seconds}`);
        return { words: "The kick is late." };
      },
    }).start(job);
    await ends("done");
    expect(heard).toEqual(["Is the beat steady? 8"]);
    expect(asked[1]).toMatchObject({ role: "builder" });
    expect(asked[1]?.history[0]?.results).toContain("1. The kick is late.");
  });

  it("asks the listening model only when something really sounds, and says plainly when it could not hear", async () => {
    let asks = 0;
    const ears = (recorded: Recorded | null, answers = true) =>
      earsOf({
        record: async () => recorded,
        watch: async () => {
          asks += 1;
          return answers ? { about: "A steady kick, the hat is too loud.", length: "0:08", moments: [{ at: "0:01", seen: "The studio", said: "" }], words: [], heard: true } : null;
        },
      })({ goal: "Is it good?", seconds: 8 }, new AbortController().signal);
    const loud: Recorded = { video: "data:video/webm;base64,AAAA", sound: true, peak: 1, level: 0.1 };
    expect((await ears(null)).words).toBe(deafWords);
    expect((await ears({ ...loud, sound: false })).words).toBe(deafWords);
    expect((await ears({ ...loud, peak: 0 })).words).toContain("no sound at all");
    expect(asks).toBe(0);
    const { words } = await ears(loud);
    expect(words).toContain("loudest point 0.0 dB, usual level -20.0 dB, so it is too loud");
    expect(words).toContain("the hat is too loud");
    expect((await ears(loud, false)).words).toContain("how it sounds is not known");
  });

  it("keeps its list and its notebook between steps, shows which thing it is on, and the percent rises inside a piece", async () => {
    const todo = [{ what: "Make the beat file", done: true }, { what: "Bring it into the studio", done: false }];
    await open((ask) => {
      if (ask.role === "checker") {
        return honest(ask);
      }
      return ask.piece.name === "Sketch" && ask.history.length === 0 ? craft({ todo, keep: "The project is at https://studio.test/p/1", actions: [look("screen")] }) : honest(ask);
    }, [plan()]).start(job);
    await ends("done");
    expect(asked[1]).toMatchObject({ todo, keep: "The project is at https://studio.test/p/1" });
    expect(asked.filter((ask) => ask.piece.name === "Colour").every((ask) => ask.todo.length === 0 && ask.keep !== "")).toBe(true);
    expect(views.some((view) => view.live?.piece === "2 of 2: Bring it into the studio" && view.percent > 0 && view.percent < 50)).toBe(true);
  });

  const onScreen = (verdict: { readonly unsure: boolean }): Script => (ask) => {
    if (ask.role === "checker") {
      return ask.history.length === 0 ? craft({ actions: [look("screen")] }) : craft({ verdict: { passed: false, found: "The Library was not seen.", fixes: ["Show the Library"], ...verdict } });
    }
    return ask.history.at(-1)?.say === "Set it" ? craft({ done: "The tempo is 128" }) : craft({ say: "Set it", actions: [{ kind: "hands", goal: "Set the tempo" }] });
  };

  it("goes on when nothing on the screen is wrong and only something stays unconfirmed, and says so at the end", async () => {
    await open(onScreen({ unsure: true }), [plan()]).start(job);
    const done = await ends("done");
    expect(made().filter((name) => name === "Sketch")).toHaveLength(2);
    expect(done).toMatchObject({ percent: 100, line: "Finished. What I could not confirm is in the remarks" });
    expect(done.remarks).toEqual([{ what: "Not confirmed: Sketch", why: "The Library was not seen." }, { what: "Not confirmed: Colour", why: "The Library was not seen." }]);
  });

  it("compares the screen with what it left after a break, puts back what is missing and goes on with the same piece", async () => {
    let shop: Workshop | null = null;
    const worker = (stopAt: string | null): Script => (ask) => {
      if (ask.piece.name === stopAt) {
        shop?.stop();
      }
      if (ask.role === "checker") {
        return ask.history.length === 0 ? craft({ actions: [look("screen")] }) : craft({ verdict: passed });
      }
      return ask.history.at(-1)?.say === "Draw it" ? craft({ done: `${ask.piece.name} is drawn` }) : craft({ say: "Draw it", actions: [{ kind: "hands", goal: `Draw ${ask.piece.name}` }] });
    };
    shop = open(worker("Colour"), [plan()]);
    await shop.start(job);
    await ends("stopped");
    asked = [];
    await open(worker(null), [plan()]).start(job);
    await ends("done");
    const notes = asked.filter((ask) => ask.role === "builder").map((ask) => ask.history.filter((step) => step.results.includes("put back only that")).length);
    expect(made()).toEqual(["Colour", "Colour"]);
    expect(notes).toEqual([1, 1]);
    expect(asked[0]?.finished[0]).toContain("Sketch is drawn");
    expect(planned).toHaveLength(1);
  });

  it("goes on to the next piece when an older run left a finished one in an endless check", async () => {
    let shop: Workshop | null = null;
    shop = open((ask) => {
      if (ask.role === "builder" && ask.history.length === 0) {
        shop?.stop();
      }
      return craft({ actions: [look("screen")] });
    }, [plan()]);
    await shop.start(job);
    await ends("stopped");
    const file = join(home, "kept", `${job.id}.json`);
    const saved = JSON.parse(await readFile(file, "utf8")) as { going: Record<string, object> };
    const [key = "", going] = Object.entries(saved.going)[0] ?? [];
    await writeFile(file, JSON.stringify({ ...saved, going: { [key]: { ...going, phase: "build", round: 3, onScreen: true, summary: "The tempo is 128", feedback: "I could not see the Library." } } }));
    asked = [];
    await open(honest, [plan()]).start(job);
    const done = await ends("done");
    expect(made()).toEqual(["Colour"]);
    expect(done.remarks[0]).toEqual({ what: "Not confirmed: Sketch", why: "I could not see the Library." });
  });

  it("asks for the check after eight goals on the screen instead of giving more and more", async () => {
    let goals = 0;
    await open((ask) => (ask.role === "builder" ? craft({ actions: [{ kind: "hands", goal: `Goal ${ask.history.length}` }] }) : ask.history.length === 0 ? craft({ actions: [look("screen")] }) : craft({ verdict: passed })), [plan({ parts: [part("Art", "Sketch")] })], {
      hands: async () => {
        goals += 1;
        return { worked: true, words: "Did it." };
      },
    }).start(job);
    expect(await ends("done")).toMatchObject({ percent: 100 });
    expect(goals).toBe(8);
  });

  it("stops at once and calls the doctor when the key no longer works, but waits through a short network break", async () => {
    const held: string[] = [];
    let asks = 0;
    const dead = async (): Promise<CraftReply> => {
      asks += 1;
      return { type: "failed", reason: "refused", detail: "The key expired." };
    };
    const blocked = (id: string, { kind }: { readonly kind: string }): void => void held.push(`${id === job.id} ${kind}`);
    await open(honest, [plan()], { craft: dead, doctor: async () => ({ kind: "key", balance: null }), blocked }).start(job);
    expect((await ends("stopped")).trouble).toContain("My key to the thinking models");
    expect([asks, held]).toEqual([1, ["true key"]]);

    asks = 0;
    await open(honest, [plan()], { craft: async (ask) => (asks === 0 ? dead() : { type: "crafted", craft: await honest(ask), refused: [], model: "m", usage }), doctor: async () => ({ kind: "offline", balance: null }), blocked }).start(job);
    expect((await ends("done")).percent).toBe(100);
    expect(held).toHaveLength(1);
  });

  it("repairs a wrong piece on the screen once, then leaves it instead of going round and round", async () => {
    await open(onScreen({ unsure: false }), [plan({ parts: [part("Art", "Sketch")] })]).start(job);
    expect((await ends("done")).remarks[0]?.what).toBe("Not solved: Sketch");
    expect(asked.filter((ask) => ask.role === "checker" && ask.history.length === 1)).toHaveLength(2);
  });

  it("keeps the percent of an unfinished piece after a stop and a restart", async () => {
    let shop: Workshop | null = null;
    shop = open(onScreen({ unsure: true }), [plan()], {
      hands: async ({ went }) => {
        went(0.5);
        shop?.stop();
        return { worked: true, words: "Half of it." };
      },
    });
    await shop.start(job);
    expect(await ends("stopped")).toMatchObject({ percent: 22 });
    expect(await open(honest, [plan()]).views()).toMatchObject([{ percent: 22 }]);
  });

  it("leaves a piece when the hands failed three times in a row, and tells the builder each time to find another way", async () => {
    let goals = 0;
    const shop = open((ask) => (ask.role === "builder" && ask.piece.name === "Sketch" ? craft({ actions: [{ kind: "hands", goal: "Click Studio" }] }) : honest(ask)), [plan()], {
      hands: async () => {
        goals += 1;
        return { worked: false, words: "The screen changed." };
      },
    });
    await shop.start(job);
    const done = await ends("done");
    expect(goals).toBe(3);
    expect(asked[2]?.history[1]?.results).toContain("failed 2 times in a row");
    expect(done.remarks[0]).toMatchObject({ what: "Not solved: Sketch", why: expect.stringContaining("The screen changed.") as string });
    expect(made().at(-1)).toBe("Colour");
  });

  it("looks only at the project, its own server and the screen", async () => {
    const folder = new WorkshopFolder(join(home, "project"));
    await folder.prepare();
    await writeFile(join(folder.root, "a.png"), "x");
    expect(await sightOf("a.png", folder)).toEqual({ kind: "picture", path: join(folder.root, "a.png") });
    expect(await sightOf("film.MP4", folder)).toMatchObject({ kind: "video" });
    expect(await sightOf("logo.svg", folder)).toMatchObject({ kind: "page", address: null });
    expect(await sightOf("http://localhost:3000/pay?x=1", folder)).toEqual({ kind: "page", address: "http://localhost:3000/pay?x=1", path: null });
    for (const at of ["https://example.com", "http://localhost.evil.com", "http://localhost@evil.com", "file:///C:/hers.png", "../hers.png", ".env", "plan.dwg"]) {
      await expect(sightOf(at, folder), at).rejects.toThrow();
    }
  });
});

describe("one job for VENOM's hands", () => {
  const task = (status: Task["status"], result: string | null = null) => ({ id: "t", status, result, brief: null, checklist: [] }) as unknown as Task;
  const errand = (more: Partial<HandsErrand> = {}): HandsErrand => ({ goal: "Draw", title: "Poster", brief: { plan: [], deliverable: null, notes: ["Use the novemba account"], sources: [] }, began: () => undefined, heard: () => undefined, went: () => undefined, ...more });
  const hands = (more: Partial<Parameters<typeof handsOf>[0]> = {}) => {
    let tell: (task: Task) => void = () => undefined;
    const stop = vi.fn(async () => undefined);
    const use = handsOf({ start: async (): Promise<TaskResult> => ({ ok: true, task: task("running") }), stop, tasks: async () => [], follow: (listener) => ((tell = listener), () => undefined), hear: () => () => undefined, everyMs: 10, ...more });
    return { use, stop, tell: (next: Task) => tell(next) };
  };

  it("waits through her questions until the hands really end", async () => {
    const { use, tell } = hands();
    const done = use(errand(), new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 5));
    tell(task("awaiting_confirmation"));
    tell({ ...task("completed", "Other"), id: "other" });
    tell(task("completed", "Saved it"));
    expect(await done).toEqual({ worked: true, words: "Saved it" });
  });

  it("tells how much of its steps is done, so the percent moves while it works", async () => {
    const shares: number[] = [];
    const { use, tell } = hands();
    const done = use(errand({ went: (share) => void shares.push(share) }), new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 5));
    tell({ ...task("running"), checklist: [{ words: "Sign in", state: "done" }, { words: "Set the tempo", state: "now" }] });
    tell(task("completed", "Saved it"));
    await done;
    expect(shares).toEqual([0.5]);
    const parts = [{ name: "Studio", result: "", done: 0, total: 12 }];
    expect([0, 0.5, 1].map((share) => percentWith({ parts }, share))).toEqual([0, 3, 7]);
    expect(percentWith({ parts: [{ name: "Studio", result: "", done: 3, total: 4 }] }, 1)).toBe(97);
  });

  it("notices an end it was not told about, a hand that cannot start, and her stop", async () => {
    expect(await hands({ tasks: async () => [task("failed", "The program closed")] }).use(errand(), new AbortController().signal)).toEqual({ worked: false, words: "VENOM's hands did not finish: The program closed" });
    expect(await hands({ start: async () => ({ ok: false, code: "network", reason: "No gateway." }) }).use(errand(), new AbortController().signal)).toMatchObject({ worked: false, words: expect.stringContaining("No gateway.") as string });
    const abort = new AbortController();
    const { use, stop } = hands();
    const done = use(errand(), abort.signal);
    setTimeout(() => abort.abort(), 15);
    expect(await done).toMatchObject({ worked: false });
    expect(stop).toHaveBeenCalledWith("t");
  });
});

describe("what she already said about a job", () => {
  const spoken = (request_id: string, speaker: "user" | "venom", text: string) => ({ type: "message", request_id, message: { speaker, text } }) as MessageEvent;
  const twice: Script = (ask) => (ask.role === "builder" && ask.history.length < 2 ? craft({ actions: [{ kind: "hands", goal: "Open the site" }] }) : honest(ask));

  it("goes with VENOM's hands, and what she tells them stays for the next hands, the builder, the checker and tomorrow", async () => {
    const errands: HandsErrand[] = [];
    const noted: Job = { ...job, description: "Make a beat with the novemba account.", notes: ["Which tempo: 75 BPM"] };
    const shop = open(twice, [plan({ parts: [part("Art", "Sketch")], facts: [{ says: "The tempo is 75.", source: "job", quote: "75 BPM" }] })], {
      hands: async (errand) => {
        errands.push(errand);
        errand.began(`task-${errands.length}`);
        await vi.waitFor(() => expect(views.at(-1)?.live?.hands).toBe(`task-${errands.length}`));
        errand.heard("Use the second one");
        return { worked: true, words: "Opened." };
      },
    });
    await shop.start(noted);
    const done = await ends("done");
    const told = errands.map((errand) => errand.brief.notes.join("\n"));
    expect(told).toHaveLength(2);
    expect(told[0]).toContain("Make a beat with the novemba account.");
    expect(told[0]).toContain("Which tempo: 75 BPM");
    expect(told[0]).not.toContain("Use the second one");
    expect(told[1]).toContain("Use the second one");
    expect(asked[0]?.notes).toBe("- Which tempo: 75 BPM");
    expect(asked.filter((ask) => ask.role === "checker").every((ask) => ask.notes.includes("Use the second one"))).toBe(true);
    expect(done).toMatchObject({ facts: 1, unproved: 0 });
    expect(JSON.parse(await readFile(join(home, "kept", "job-1.json"), "utf8"))).toMatchObject({ notes: ["Which tempo: 75 BPM"], heard: ["Use the second one"] });
  });

  it("keeps an answer with its question and words for the job, never talk or VENOM's own pause questions", async () => {
    let say: (event: MessageEvent) => void = () => undefined;
    let tell: (task: Task) => void = () => undefined;
    const heard: string[] = [];
    const at = (asking: unknown, status = "awaiting_confirmation") => ({ id: "t", status, result: "Ok", brief: null, asking, checklist: [] }) as unknown as Task;
    const use = handsOf({ start: async (): Promise<TaskResult> => ({ ok: true, task: at(null, "running") }), stop: async () => undefined, tasks: async () => [], follow: (listener) => ((tell = listener), () => undefined), hear: (listener) => ((say = listener), () => undefined) });
    const done = use({ goal: "Open", title: "Beat", brief: screenBrief({ words: "x", added: [], notes: [], heard: [] }), began: () => undefined, heard: (words) => void heard.push(words), went: () => undefined }, new AbortController().signal);
    await new Promise((resolve) => setTimeout(resolve, 5));
    tell(at({ question: "Which account?", choices: [], stuck: null, pause: null }));
    say(spoken("1", "user", "novemba"));
    say(spoken("1", "venom", heardReplies.answered));
    tell(at(null, "running"));
    say(spoken("2", "user", "make it slower"));
    say(spoken("2", "venom", heardReplies.guided));
    say(spoken("3", "user", "how far are you?"));
    say(spoken("3", "venom", "Half way."));
    tell(at(null, "completed"));
    await done;
    expect(heard).toEqual(['VENOM asked: "Which account?" She answered: novemba', "make it slower"]);
  });

  it("fits what the hands may be told, with the start of her job and her newest words", () => {
    const words = `${"first ".repeat(20)}${"word ".repeat(760)}`;
    const brief = screenBrief({ words, added: ["added"], notes: Array.from({ length: 20 }, (_, index) => `note ${index} ${"n".repeat(1500)}`), heard: ["the newest"] });
    expect(StartJob.shape.brief.safeParse(brief).success).toBe(true);
    expect(brief.notes[1]).toContain("first first");
    expect(brief.notes.at(-1)).toBe("the newest");
    expect(StartJob.shape.brief.parse(screenBrief({ words: "x".repeat(4000), added: [], notes: [" "], heard: [] })).notes.slice(1).join("")).toBe("x".repeat(4000));
    const notes = herNotes({ notes: Array.from({ length: 20 }, () => "n".repeat(2000)), heard: ["the newest"] });
    expect(notes.length).toBeLessThanOrEqual(6000);
    expect(notes.endsWith("- the newest")).toBe(true);
    expect(hearing(["a", "b"], "a")).toEqual(["b", "a"]);
  });
});

describe("what fits in one thought", () => {
  it("keeps the first facts and the newest ones, and her newest words", () => {
    const facts = Array.from({ length: 90 }, (_, index) => ({ says: `fact ${index}`, source: "job", quote: "q" }));
    const told = factsToTell(facts);
    expect([told.length, told[0], told[39], told[40], told.at(-1)]).toEqual([60, "fact 0", "fact 39", "fact 70", "fact 89"]);
    const words = jobWords("j".repeat(4000), [...Array.from({ length: 5 }, () => "old ".repeat(200)), "the newest"]);
    expect(words.length).toBeLessThanOrEqual(4000);
    expect(words.endsWith("- the newest")).toBe(true);
  });
});
