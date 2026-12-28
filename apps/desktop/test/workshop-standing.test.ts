import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Blueprint, BlueprintRequest, Craft, CraftAction, CraftReply, CraftRequest } from "@venom/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../src/shared/bridge.ts";
import type { BuildView } from "../src/shared/build-view.ts";
import { Workshop, type WorkshopOptions } from "../src/main/workshop.ts";
import { noComputer } from "../src/main/workshop-computer.ts";
import { stageOf } from "../src/main/workshop-stage.ts";
import { brokenIn, changesOf, changesTold } from "../src/main/workshop-standing.ts";

type Ask = Omit<CraftRequest, "request_id">;

const usage = { input_tokens: 1, output_tokens: 1, cost_micro_usd: 1 };
const job: Job = { id: "job-1", title: "Camp", description: "Make the camp website.", folder: null, files: [], notes: [], links: [], understanding: null, tone: 0, last: null, created_at: "2026-12-27T08:00:00.000Z" };
const piece = (name: string) => ({ name, task: `Make ${name}`, proof: "It works", needs: [] });
const plan = (more: Partial<Blueprint> = {}): Blueprint => ({ kind: "build", name: "Camp", stack: "TypeScript", run: "npm start", facts: [], parts: [{ name: "Site", result: "Opens", pieces: [piece("Home"), piece("Rooms"), piece("Booking")] }], needs: [], remains: [], ideas: [], drop: [], ...more });
const craft = (more: Partial<Craft> = {}): Craft => ({ say: "Working", actions: [], done: null, verdict: null, ...more });
const write = (path: string, content = "made\n"): CraftAction => ({ kind: "write", path, content });
const passed = { passed: true, found: "I ran it.", fixes: [] };
const prove: CraftAction = { kind: "run", command: "prove", seconds: 5 };

let home = "";
let views: BuildView[] = [];
let asked: Ask[] = [];
let planned: Omit<BlueprintRequest, "request_id">[] = [];
let ran: string[] = [];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "venom-stand-"));
  [views, asked, planned, ran] = [[], [], [], []];
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const honest = (ask: Ask): Craft => (ask.role === "builder" ? craft({ actions: [write(`${ask.piece.name}.ts`)], done: `${ask.piece.name} works` }) : ask.history.length === 0 ? craft({ actions: [prove] }) : craft({ verdict: passed }));

function open(script: (ask: Ask, signal: AbortSignal) => Craft | Promise<Craft> = honest, plans: readonly Blueprint[] = [plan()], more: Partial<WorkshopOptions> = {}): Workshop {
  return new Workshop({
    kept: join(home, "kept"),
    projects: join(home, "projects"),
    setup: async () => ({ type: "failed", reason: "internal", detail: "none" }),
    computer: async () => noComputer,
    stage: stageOf({ place: join(home, "shown"), openPath: async () => "", openPage: () => undefined, launch: () => ({ stop: () => undefined }) }),
    plan: async (ask) => {
      planned.push(ask);
      return { type: "planned", blueprint: plans[planned.length - 1] ?? plan({ parts: [] }), model: "m", usage };
    },
    craft: async (ask, signal): Promise<CraftReply> => {
      asked.push(ask);
      return { type: "crafted", craft: await script(ask, signal), refused: [], model: "m", usage };
    },
    run: async (command) => {
      ran.push(command);
      return { kind: "ran", ran: { command, output: "ok", code: 0, cut: false }, worked: true, summary: "" };
    },
    gather: async () => ({ texts: [], unread: [] }),
    errand: async () => ({ ok: true }),
    look: async () => ({ words: "", pictures: [] }),
    hands: async () => ({ worked: true, words: "" }),
    openPage: () => undefined,
    openText: () => undefined,
    openFolder: () => undefined,
    changed: (view) => void views.push(view),
    working: () => undefined,
    waitsMs: [1],
    growMs: 1,
    ...more,
  });
}

const comes = async (state: BuildView["state"]): Promise<BuildView> => {
  await vi.waitFor(() => expect(views.at(-1)?.state).toBe(state), { timeout: 5000 });
  return views.at(-1) as BuildView;
};
const waits = (signal: AbortSignal): Promise<never> => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("left")), { once: true }));
const stopsAt = (name: string, step: number) => (ask: Ask, signal: AbortSignal): Craft | Promise<Craft> => {
  if (ask.role !== "builder" || ask.piece.name !== name) {
    return honest(ask);
  }
  return ask.history.length < step ? craft({ say: `Step ${ask.history.length + 1}`, actions: [write(`${name}-${ask.history.length + 1}.ts`)] }) : waits(signal);
};
const stopped = async (name: string, step: number): Promise<BuildView> => {
  const shop = open(stopsAt(name, step));
  await shop.start(job);
  await vi.waitFor(() => expect(asked.filter((ask) => ask.role === "builder" && ask.piece.name === name)).toHaveLength(step + 1), { timeout: 5000 });
  shop.stop();
  const view = await comes("stopped");
  [views, asked, ran] = [[], [], []];
  return view;
};
const pieces = (): string[] => asked.filter((ask) => ask.role === "builder").map((ask) => ask.piece.name);

describe("a plan before any work", () => {
  it("makes the plan, waits for her, changes it with her words, and starts only when she says so", async () => {
    const more = plan({ parts: [{ name: "More", result: "Seen", pieces: [piece("Map")] }] });
    const shop = open(honest, [plan(), more]);
    await shop.press(job);
    const ready = await comes("ready");
    expect(ready).toMatchObject({ percent: 0, stand: { done: 0, total: 3, at: null, next: "Home" } });
    expect(ready.line).toContain("3 pieces of work");
    expect(asked).toHaveLength(0);
    expect(await shop.add(job, "Also a map")).toEqual({ ok: true });
    await vi.waitFor(() => expect(views.at(-1)).toMatchObject({ state: "ready", stand: { total: 4 } }));
    expect(asked).toHaveLength(0);
    expect((await shop.plan(job.id))?.parts.map((part) => part.pieces.map((one) => [one.name, one.state]))).toEqual([[["Home", "next"], ["Rooms", "next"], ["Booking", "next"]], [["Map", "next"]]]);

    const later = open(honest, []);
    expect(await later.views()).toMatchObject([{ state: "ready" }]);
    await later.press(job);
    await comes("done");
    expect(planned).toHaveLength(2);
    expect(pieces()).toEqual(["Home", "Rooms", "Booking", "Map"]);
    expect((await later.plan(job.id))?.parts[0]?.pieces[0]?.state).toBe("done");
  });

  it("plans and works in one go when her calendar starts the job", async () => {
    await open().start(job);
    await comes("done");
    expect(pieces()).toEqual(["Home", "Rooms", "Booking"]);
  });

  it("touches nothing for one small thing until she starts it", async () => {
    const errand = vi.fn(async () => ({ ok: true as const }));
    const shop = open(honest, [plan({ kind: "errand", parts: [] })], { errand });
    await shop.press(job);
    await comes("ready");
    expect(errand).not.toHaveBeenCalled();
    await shop.press(job);
    await comes("done");
    expect(errand).toHaveBeenCalledOnce();
    expect(planned).toHaveLength(1);
  });
});

describe("going on after a stop", () => {
  it("knows the exact step, sees that nothing changed, and goes on from there without planning again", async () => {
    expect((await stopped("Rooms", 2)).stand).toMatchObject({ done: 1, total: 3, at: "Rooms", step: 2, next: "Booking" });
    await open().press(job);
    const done = await comes("done");
    expect(planned).toHaveLength(1);
    expect(asked[0]).toMatchObject({ role: "builder", piece: { name: "Rooms" } });
    expect(asked[0]?.history.map((step) => step.say)).toEqual(["Step 1", "Step 2"]);
    expect(pieces()).toEqual(["Rooms", "Booking"]);
    expect(done.stand?.checked).toContain("Nothing changed");
  });

  it("does not guess what a step did when it was stopped in the middle of it", async () => {
    const shop = open(honest, [plan()], { run: (_command, signal) => waits(signal).catch(() => ({ kind: "stopped" as const })), craft: async (ask) => (asked.push(ask), { type: "crafted", craft: craft({ say: "Building", actions: [prove] }), refused: [], model: "m", usage }) });
    await shop.start(job);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await vi.waitFor(async () => expect(await readFile(join(home, "kept", "job-1.json"), "utf8")).toContain("in the middle of this step"));
    shop.stop();
    await comes("stopped");
    asked = [];
    await open().press(job);
    await comes("done");
    expect(asked[0]?.history[0]?.results).toContain("not known which of its actions were carried out");
    expect(asked[0]?.history[0]?.results).toContain("1. Run prove");
  });

  it("proves the finished work again when files changed, and repairs a finished piece that broke before anything else", async () => {
    const view = await stopped("Rooms", 1);
    await writeFile(join(view.folder, "Home.ts"), "broken", "utf8");
    await rm(join(view.folder, "Rooms-1.ts"));
    await open((ask) => (ask.piece.name === "Checking the finished work" && ask.history.length > 0 ? craft({ verdict: { passed: false, found: "The home page is empty.", fixes: ["1.1: the home page shows nothing"] } }) : honest(ask))).press(job);
    const done = await comes("done");
    const check = asked[0];
    expect(check).toMatchObject({ role: "checker", finished: ["1.1 Site / Home: Home works"] });
    expect(check?.piece.task).toContain("Home.ts (changed)");
    expect(check?.piece.task).toContain("Rooms-1.ts (missing)");
    expect(pieces()).toEqual(["Home", "Rooms", "Booking"]);
    expect(asked.find((ask) => ask.role === "builder")?.feedback).toContain("the home page shows nothing");
    expect(asked.find((ask) => ask.role === "builder" && ask.piece.name === "Rooms")?.history.at(-1)?.results).toContain("Rooms-1.ts (missing)");
    expect(views.some((seen) => seen.stand?.checked?.includes("repair it first: Home") === true && seen.stand.done === 0)).toBe(true);
    expect(done.percent).toBe(100);
  });

  it("keeps her own change when the finished work still works, and checks again when the check itself was stopped", async () => {
    const view = await stopped("Rooms", 1);
    await writeFile(join(view.folder, "Home.ts"), "her own words", "utf8");
    const shop = open((ask, signal) => (ask.piece.name === "Checking the finished work" ? waits(signal) : honest(ask)));
    await shop.press(job);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    shop.stop();
    await comes("stopped");
    [views, asked] = [[], []];
    await open().press(job);
    const done = await comes("done");
    expect(asked[0]?.piece.name).toBe("Checking the finished work");
    expect(done.stand?.checked).toContain("The finished work still works");
    expect(pieces()).toEqual(["Rooms", "Booking"]);
    expect(await readFile(join(view.folder, "Home.ts"), "utf8")).toBe("her own words");
  });

  const closedAt = async (name: string, step: number, role: Ask["role"] = "builder"): Promise<void> => {
    let dead = false;
    const never = new Promise<never>(() => undefined);
    const shop = open((ask) => {
      if (dead) {
        return never;
      }
      if (ask.piece.name === name && ask.role === role && ask.history.length === step) {
        dead = true;
        return never;
      }
      return ask.piece.name === name && ask.role === "builder" && role === "builder" ? craft({ say: `Step ${ask.history.length + 1}`, actions: [write(`${name}-${ask.history.length + 1}.ts`)] }) : honest(ask);
    }, [plan()], { changed: (view) => void (dead || views.push(view)) });
    await shop.start(job);
    await vi.waitFor(() => expect(dead).toBe(true), { timeout: 5000 });
    [views, asked, ran] = [[], [], []];
  };

  it("goes on at once from the same step when VENOM was closed in the middle of a piece, and checks nothing again", async () => {
    await closedAt("Rooms", 2);
    const later = open();
    expect(await later.views()).toMatchObject([{ state: "stopped", stand: { done: 1, at: "Rooms", step: 2 } }]);
    await later.press(job);
    const done = await comes("done");
    expect(planned).toHaveLength(1);
    expect(asked[0]).toMatchObject({ role: "builder", piece: { name: "Rooms" } });
    expect(asked[0]?.history.map((step) => step.say)).toEqual(["Step 1", "Step 2"]);
    expect(done.stand?.checked).toContain("Nothing changed");
  });

  it("knows the file it was writing when it was closed as its own work", async () => {
    let writing = false;
    const stuck = open((ask) => (ask.piece.name === "Rooms" && ask.role === "builder" ? craft({ say: "Two files", actions: [write("Rooms-1.ts"), prove] }) : honest(ask)), [plan()], {
      changed: (view) => void (writing || views.push(view)),
      run: async (command) => {
        if ((asked.at(-1)?.piece.name ?? "") === "Rooms") {
          writing = true;
          return new Promise(() => undefined);
        }
        return { kind: "ran", ran: { command, output: "ok", code: 0, cut: false }, worked: true, summary: "" };
      },
    });
    await stuck.start(job);
    await vi.waitFor(() => expect(writing).toBe(true), { timeout: 5000 });
    asked = [];
    await open().press(job);
    await comes("done");
    expect(asked[0]).toMatchObject({ role: "builder", piece: { name: "Rooms" } });
    expect(asked[0]?.history[0]?.results).toContain("not known which of its actions were carried out");
  });

  it("keeps what the checker already proved when VENOM was closed during the check", async () => {
    await closedAt("Rooms", 1, "checker");
    await open().press(job);
    await comes("done");
    expect(asked[0]).toMatchObject({ role: "checker", piece: { name: "Rooms" } });
    expect(asked[0]?.history).toHaveLength(1);
  });

  it("shows that it goes on before it looks at the computer again", async () => {
    await closedAt("Rooms", 1);
    let line: string | undefined;
    await open(honest, [], { computer: async () => {
      await vi.waitFor(() => expect(views).not.toHaveLength(0));
      line = views.at(-1)?.line;
      return noComputer;
    } }).press(job);
    await comes("done");
    expect(line).toBe("Going on from where it stopped");
  });

  it("goes back to the check, not to the building, when it was stopped while checking", async () => {
    const shop = open((ask, signal) => (ask.role === "checker" ? waits(signal) : honest(ask)));
    await shop.start(job);
    await vi.waitFor(() => expect(asked.at(-1)?.role).toBe("checker"));
    shop.stop();
    await comes("stopped");
    asked = [];
    await open().press(job);
    await comes("done");
    expect(asked[0]).toMatchObject({ role: "checker", piece: { name: "Home" } });
    expect(pieces()).toEqual(["Rooms", "Booking"]);
  });
});

describe("comparing files", () => {
  it("names what changed, went missing and is new, and reads piece numbers out of a verdict", () => {
    const changes = changesOf({ a: "1", b: "1", c: "1" }, { a: "1", b: "2", d: "1" });
    expect(changesTold(changes)).toBe("b (changed), c (missing), d (new)");
    expect(changesTold(Array.from({ length: 14 }, (_, index) => ({ path: `f${index}`, how: "new" as const })))).toContain("and 2 more");
    const { broken, loose } = brokenIn({ passed: false, found: "x", fixes: ["1.1: gone", "Piece is slow", "2.10: empty", "9.9: none"] }, new Set(["0.0", "1.9"]));
    expect([...broken.keys()]).toEqual(["0.0", "1.9"]);
    expect(loose).toEqual(["Piece is slow", "9.9: none"]);
  });
});
