import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Blueprint, BlueprintReply, Craft, CraftReply, CraftRequest, RefusedAction } from "@venom/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildView } from "../src/shared/build-view.ts";
import { noComputer } from "../src/main/workshop-computer.ts";
import { stageOf } from "../src/main/workshop-stage.ts";
import type { Job } from "../src/shared/bridge.ts";
import { planningWords, Workshop, workshopLimits, type WorkshopOptions } from "../src/main/workshop.ts";
import { projectsPlace, WorkshopFolder, withoutSecrets } from "../src/main/workshop-folder.ts";
import { proveFacts, shelve } from "../src/main/workshop-papers.ts";

const usage = { input_tokens: 1, output_tokens: 1, cost_micro_usd: 1 };
const job: Job = { id: "job-1", title: "Wallet", description: "Build the wallet from my document.", folder: null, files: [], notes: ["Kinyarwanda first"], links: [], understanding: null, tone: 0, last: null, created_at: "2026-12-26T08:00:00.000Z" };
const stripe = { key: "STRIPE_SECRET_KEY", name: "Stripe test key", why: "To take test payments.", page: "https://dashboard.stripe.com/test/apikeys", steps: [{ say: "Sign in.", personal: true }] };
const piece = (name: string, needs: string[] = []) => ({ name, task: `Build ${name}`, proof: "The tests pass", needs });
const blueprint = (more: Partial<Blueprint> = {}): Blueprint => ({
  kind: "build",
  name: "Ovenna Wallet",
  stack: "TypeScript",
  run: "pnpm start",
  facts: [
    { says: "Fees are 1 percent.", source: "wallet.pdf", quote: "a fee of 1 percent" },
    { says: "Works offline.", source: "wallet.pdf", quote: "works fully offline" },
  ],
  parts: [{ name: "Core", result: "Balances work", pieces: [piece("Setup"), piece("Ledger")] }],
  needs: [],
  remains: [{ what: "A payment licence", why: "Real money needs one." }],
  ideas: [],
  drop: [],
  ...more,
});
const craft = (more: Partial<Craft> = {}): Craft => ({ say: "Working", actions: [], done: null, verdict: null, ...more });
const run = (command = "test") => ({ kind: "run" as const, command, seconds: 5 });
const passed = { passed: true, found: "I ran the tests.", fixes: [] };

let home = "";
let views: BuildView[] = [];
let asked: Omit<CraftRequest, "request_id">[] = [];
let commands: { readonly command: string; readonly folder: string | undefined }[] = [];
let opened: string[] = [];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "venom-shop-"));
  views = [];
  asked = [];
  commands = [];
  opened = [];
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

type Script = (ask: Omit<CraftRequest, "request_id">) => Craft | { readonly craft: Craft; readonly refused: RefusedAction[] };

const honest: Script = (ask) => {
  if (ask.role === "builder") {
    return craft({ actions: [{ kind: "write", path: `src/${ask.piece.name}.ts`, content: "export const ready = true;\n" }, run()], done: `${ask.piece.name} works` });
  }
  return ask.history.length === 0 ? craft({ say: "Running the tests", actions: [run("prove")] }) : craft({ verdict: passed });
};

function open(script: Script, plan: Blueprint = blueprint(), more: Partial<WorkshopOptions> = {}): Workshop {
  return new Workshop({
    kept: join(home, "kept"),
    projects: join(home, "projects"),
    setup: async () => ({ type: "failed", reason: "internal", detail: "none" }),
    computer: async () => noComputer,
    stage: stageOf({ place: join(home, "shown"), openPath: async () => "", openPage: () => undefined, launch: () => ({ stop: () => undefined }) }),
    plan: async (): Promise<BlueprintReply> => ({ type: "planned", blueprint: plan, model: "m", usage }),
    craft: async (ask): Promise<CraftReply> => {
      asked.push(ask);
      const said = script(ask);
      return { type: "crafted", ...("craft" in said ? said : { craft: said, refused: [] }), model: "m", usage };
    },
    run: async (command, _signal, options) => {
      commands.push({ command, folder: options.folder });
      return { kind: "ran", ran: { command, output: "ok", code: 0, cut: false }, worked: true, summary: "" };
    },
    gather: async () => ({ texts: [{ name: "wallet.pdf", text: "Ovenna takes a fee\nof 1 percent on each payment." }], unread: ["logo.png: a picture"] }),
    errand: async () => ({ ok: true }),
    look: async () => ({ words: "", pictures: [] }),
    hands: async () => ({ worked: true, words: "" }),
    openPage: (address) => void opened.push(address),
    openText: (path) => void opened.push(path),
    openFolder: (path) => void opened.push(path),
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

describe("building a whole job in the workshop", () => {
  it("builds every piece, has each one proved by a separate checker, and ends with what remains", async () => {
    const shop = open(honest);
    expect(await shop.start(job)).toEqual({ ok: true });
    const done = await ends("done");
    expect(done).toMatchObject({ percent: 100, facts: 1, unproved: 1, need: null, remarks: [{ what: "A payment licence" }] });
    expect(asked.map((ask) => `${ask.role}:${ask.piece.name}`)).toEqual(["builder:Setup", "checker:Setup", "checker:Setup", "builder:Ledger", "checker:Ledger", "checker:Ledger"]);
    expect(asked[3]?.finished).toEqual(["1.1 Core / Setup: Setup works"]);
    expect(asked[0]?.facts).toEqual(["Fees are 1 percent."]);
    expect(commands.every((ran) => ran.folder === done.folder)).toBe(true);
    expect(await readFile(join(done.folder, "src/Ledger.ts"), "utf8")).toContain("ready");
    const plan = await readFile(join(done.folder, "VENOM plan.md"), "utf8");
    expect(plan).toContain('From wallet.pdf: "a fee of 1 percent"');
    expect(plan.indexOf("Works offline.")).toBeGreaterThan(plan.indexOf("did not find these words"));
    expect(plan).toContain("- [x] Ledger: Ledger works");
    expect(plan).toContain("logo.png: a picture");
    expect(await readFile(join(done.folder, "docs/sources/01 wallet pdf.txt"), "utf8")).toContain("1 percent");
    expect(await readFile(join(done.folder, "VENOM remarks.md"), "utf8")).toContain("A payment licence");
  });

  it("does not believe a checker that ran nothing, and sends work back with what to fix", async () => {
    let checks = 0;
    const shop = open((ask) => {
      if (ask.role === "builder") {
        return honest(ask);
      }
      checks += 1;
      return checks === 1 ? craft({ verdict: passed }) : checks === 2 ? craft({ actions: [run("prove")] }) : checks === 3 ? craft({ verdict: { passed: false, found: "The fee is a stub.", fixes: ["Count the fee."] } }) : ask.history.length === 0 ? craft({ actions: [run()] }) : craft({ verdict: passed });
    });
    await shop.start(job);
    await ends("done");
    expect(asked[2]?.history[0]?.results).toContain("run the proof yourself first");
    const again = asked.find((ask) => ask.feedback !== null);
    expect(again).toMatchObject({ role: "builder", piece: { name: "Setup" }, feedback: "The fee is a stub.\n1. Count the fee." });
    expect(again?.history).toHaveLength(1);
  });

  it("takes the verdict that comes with the clean-up, but not when the clean-up fails", async () => {
    let failing = true;
    const shop = open((ask) => (ask.role === "builder" ? honest(ask) : ask.history.length === 0 ? craft({ actions: [run("prove")] }) : craft({ actions: [run("clean")], verdict: passed })), blueprint({ parts: [{ name: "Core", result: "Works", pieces: [piece("Setup")] }] }), {
      run: async (command) => {
        commands.push({ command, folder: undefined });
        const code = command === "clean" && failing ? 1 : 0;
        failing &&= command !== "clean";
        return { kind: "ran", ran: { command, output: "ok", code, cut: false }, worked: true, summary: "" };
      },
    });
    await shop.start(job);
    await ends("done");
    expect(commands.map((ran) => ran.command)).toEqual(["test", "prove", "clean", "clean"]);
    expect(asked.filter((ask) => ask.role === "checker")).toHaveLength(3);
  });

  it("shows the builder the files it just wrote, so it need not read them again", async () => {
    const big = "x".repeat(11_000);
    let steps = 0;
    const shop = open((ask) => (ask.role === "builder" && steps++ === 0 ? craft({ actions: [{ kind: "write", path: "big.txt", content: big }, { kind: "write", path: "small.txt", content: "one small file" }, run()] }) : honest(ask)));
    await shop.start(job);
    await ends("done");
    const results = asked[1]?.history[0]?.results ?? "";
    expect(results).toContain("2. Wrote small.txt, 1 lines. It holds exactly this now:\none small file");
    expect(results).not.toContain("xxxx");
    expect(results).toContain("exit code 0");
  });

  it("stops the step at a refused command and never runs it", async () => {
    let first = true;
    const shop = open((ask) => {
      if (first) {
        first = false;
        return { craft: craft({ actions: [run("wipe"), run("later")] }), refused: [{ action: 0, because: "VENOM never runs that." }] };
      }
      return honest(ask);
    });
    await shop.start(job);
    await ends("done");
    expect(commands.map((ran) => ran.command)).not.toContain("wipe");
    expect(commands.map((ran) => ran.command)).not.toContain("later");
    expect(asked[1]?.history[0]?.results).toBe("1. VENOM never runs that.\nThe 1 actions after it were not carried out.");
  });

  it("keeps telling her that a long plan is still being made, and stops telling when it is ready", async () => {
    let tries = 0;
    const answer: BlueprintReply = { type: "planned", blueprint: blueprint(), model: "m", usage };
    const slow = async (): Promise<BlueprintReply> => {
      tries += 1;
      await new Promise((resolve) => setTimeout(resolve, 60));
      return tries === 1 ? { type: "failed", reason: "timeout", detail: "slow" } : answer;
    };
    await open(honest, blueprint(), { plan: slow, beatMs: 10 }).start(job);
    const done = await ends("done");
    const planning = views.filter((view) => view.state === "planning").map((view) => view.line);
    expect(planning.length).toBeGreaterThan(5);
    expect(planning.at(-1)).toContain("try 2");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(views.at(-1)).toBe(done);
    expect(planningWords(20_000, 0)).toBe("Planning the whole job, part by part: a big job can take 10 minutes");
    expect(planningWords(61_000, 0)).toBe("Planning the whole job, part by part: 1 minute so far");
    expect(planningWords(200_000, 1)).toBe("Planning the whole job, part by part: 3 minutes so far, try 2");
  });

  it("does everything it can without the key, then asks, and goes on once it is pasted outside VENOM", async () => {
    const plan = blueprint({ needs: [stripe], parts: [{ name: "Core", result: "Works", pieces: [piece("Payments", ["STRIPE_SECRET_KEY"]), piece("Ledger")] }] });
    const shop = open(honest, plan);
    await shop.start(job);
    const waiting = await ends("needs");
    expect(waiting).toMatchObject({ percent: 50, need: { key: "STRIPE_SECRET_KEY" }, line: "Needs your Stripe test key to go on" });
    expect(asked.some((ask) => ask.piece.name === "Payments")).toBe(false);

    await shop.key(job, "STRIPE_SECRET_KEY", "page");
    await shop.key(job, "STRIPE_SECRET_KEY", "place");
    const env = join(waiting.folder, ".env");
    expect(opened).toEqual([stripe.page, env]);
    expect(await shop.key(job, "STRIPE_SECRET_KEY", "finished")).toMatchObject({ ok: false });
    await writeFile(env, (await readFile(env, "utf8")).replace("STRIPE_SECRET_KEY=", "STRIPE_SECRET_KEY=sk_test_very_secret"));
    expect(await shop.key(job, "STRIPE_SECRET_KEY", "finished")).toEqual({ ok: true });
    await ends("done");
    expect(asked.find((ask) => ask.piece.name === "Payments")?.keys).toEqual([{ key: "STRIPE_SECRET_KEY", name: "Stripe test key", ready: true }]);
  });

  it("never sends a key's value to the brain, even when a command prints it", async () => {
    const plan = blueprint({ needs: [stripe] });
    let steps = 0;
    const shop = open((ask) => (ask.role === "builder" && steps++ === 0 ? craft({ actions: [run("leak"), { kind: "read", path: ".env", line: 1 }] }) : honest(ask)), plan, {
      run: async (command, _signal, options) => {
        await writeFile(join(options.folder ?? "", ".env"), "STRIPE_SECRET_KEY=sk_test_1\n");
        return { kind: "ran", ran: { command, output: "key is sk_test_1", code: 0, cut: false }, worked: true, summary: "" };
      },
    });
    await shop.start(job);
    await ends("done");
    expect(asked[1]?.history[0]?.results).toContain("Only the user reads and fills .env");
    expect(JSON.stringify(asked.slice(2))).not.toContain("sk_test_1");
  });

  it("keeps finished work through a stop and a restart of VENOM", async () => {
    let hold: (() => void) | null = null;
    const shop = open(honest, blueprint(), {
      craft: (ask, signal) => {
        asked.push(ask);
        if (ask.piece.name === "Ledger") {
          return new Promise((_, no) => {
            hold = () => undefined;
            signal.addEventListener("abort", () => no(new Error("left")), { once: true });
          });
        }
        return Promise.resolve({ type: "crafted", craft: honest(ask) as Craft, refused: [], model: "m", usage });
      },
    });
    await shop.start(job);
    await vi.waitFor(() => expect(hold).not.toBeNull());
    shop.stop();
    expect(await ends("stopped")).toMatchObject({ percent: 50, trouble: null });

    asked = [];
    const later = open(honest);
    expect(await later.views()).toMatchObject([{ job: "job-1", state: "stopped", percent: 50 }]);
    await later.start(job);
    await ends("done");
    expect(asked.some((ask) => ask.piece.name === "Setup")).toBe(false);
  });

  it("stops after two pieces in a row it cannot solve, instead of burning on", async () => {
    const plan = blueprint({ parts: [{ name: "Core", result: "Works", pieces: [piece("One"), piece("Two"), piece("Three")] }] });
    const shop = open((ask) => (ask.role === "builder" ? honest(ask) : craft({ verdict: { passed: false, found: "Broken.", fixes: ["Fix it."] } })), plan);
    await shop.start(job);
    const view = await ends("stopped");
    expect(view.trouble).toContain("Two pieces in a row");
    expect(asked.filter((ask) => ask.role === "checker")).toHaveLength(workshopLimits.rounds * 2);
    expect(asked.some((ask) => ask.piece.name === "Three")).toBe(false);
  });

  it("rests after five hours in one day", async () => {
    let clock = new Date(2026, 11, 26, 8).getTime();
    const shop = open(honest, blueprint(), { now: () => new Date((clock += 50 * 60 * 1000)) });
    await shop.start(job);
    expect(await ends("resting")).toMatchObject({ trouble: expect.stringContaining("five hours") as string });
  });

  it("tries again when the thinking fails, then says so plainly", async () => {
    let tries = 0;
    const shop = open(honest, blueprint(), {
      craft: async (ask) => {
        tries += 1;
        asked.push(ask);
        return { type: "failed", reason: "internal", detail: "no" };
      },
    });
    await shop.start(job);
    expect((await ends("stopped")).trouble).toContain("did not answer several times");
    expect(tries).toBe(3);
    expect(asked.map((ask) => ask.history.length)).toEqual([0, 1, 1]);
    expect(asked[1]?.history[0]?.results).toContain("smaller");
  });

  it("hands a job for the screen to VENOM's hands, and works on one build at a time", async () => {
    const errand = vi.fn(async () => ({ ok: true as const }));
    const shop = open(honest, blueprint({ kind: "errand", parts: [] }), { errand });
    await shop.start(job);
    expect(await shop.start({ ...job, id: "job-2" })).toMatchObject({ ok: false });
    await ends("done");
    expect(errand).toHaveBeenCalledOnce();
  });
});

describe("the project folder", () => {
  it("stands in her own home folder, never in the Documents a company cloud copies", () => {
    const cloud = join(home, "OneDrive - Company");
    const places = { home, documents: join(cloud, "Documents"), desktop: join(cloud, "Desktop") };
    expect(projectsPlace((name) => places[name])).toBe(join(home, "VENOM Projects"));
  });

  it("lets nothing be written or read outside it, by any road", async () => {
    const folder = new WorkshopFolder(join(home, "project"));
    await folder.prepare();
    await writeFile(join(home, "hers.txt"), "hers");
    await symlink(home, join(folder.root, "way-out"), "junction");
    for (const path of ["../hers.txt", "a/../../hers.txt", join(home, "hers.txt"), "C:\\hers.txt", "way-out/hers.txt", ".env", "sub/.ENV", ".env.", ".env::$DATA"]) {
      await expect(folder.write(path, "x"), path).rejects.toThrow();
    }
    await expect(folder.read("way-out/hers.txt", 1, 500)).rejects.toThrow("outside");
    expect(await readFile(join(home, "hers.txt"), "utf8")).toBe("hers");
    expect(await readFile(join(folder.root, ".gitignore"), "utf8")).toBe(".env\n");
  });

  it("changes one exact place, keeps Windows line endings, and refuses a place that is not clear", async () => {
    const folder = new WorkshopFolder(join(home, "project"));
    await folder.prepare();
    await writeFile(join(folder.root, "a.cs"), "one\r\ntwo\r\ntwo\r\n");
    await folder.edit("a.cs", "one\ntwo", "$& 1\n2");
    expect(await readFile(join(folder.root, "a.cs"), "utf8")).toBe("$& 1\r\n2\r\ntwo\r\n");
    await folder.write("b.txt", "x x");
    await expect(folder.edit("b.txt", "x", "y")).rejects.toThrow("2 times");
    await expect(folder.edit("b.txt", "z", "y")).rejects.toThrow("not in");
  });

  it("shows the tree without installed packages, and a long file page by page", async () => {
    const folder = new WorkshopFolder(join(home, "project"));
    await folder.prepare();
    await mkdir(join(folder.root, "node_modules/x"), { recursive: true });
    await writeFile(join(folder.root, "node_modules/x/i.js"), "1");
    await folder.write("src/a.ts", Array.from({ length: 300 }, (_, index) => `line ${index + 1}`).join("\n"));
    expect(await folder.tree()).toMatch(/^\.gitignore \(5 bytes\)\nsrc\/a\.ts \(\d+ bytes\)$/u);
    const first = await folder.read("src/a.ts", 1, 1000);
    const next = Number(/read from line (\d+)/u.exec(first)?.[1]);
    expect(first.length).toBeLessThanOrEqual(1000);
    expect((await folder.read("src/a.ts", next, 1000)).split("\n")[1]).toBe(`line ${next}`);
  });

  it("reads which keys are filled in, and makes an empty place only once", async () => {
    const folder = new WorkshopFolder(join(home, "project"));
    await folder.prepare();
    await folder.makePlace(stripe);
    await folder.makePlace(stripe);
    const text = await readFile(folder.env, "utf8");
    expect(text.match(/STRIPE_SECRET_KEY=/gu)).toHaveLength(1);
    await writeFile(folder.env, `${text}MAP_KEY="abcd efgh ijkl" \nPORT=5432\n`);
    const keys = await folder.keys(new Set(["STRIPE_SECRET_KEY"]));
    expect([...keys.ready]).toEqual(["MAP_KEY", "PORT"]);
    expect(withoutSecrets({ a: ["x abcd efgh ijkl y"], n: 5432, t: true }, keys.secrets)).toEqual({ a: ["x *** y"], n: 5432, t: true });
  });
});

describe("what the plan claims against what the sources say", () => {
  it("finds a quote across line breaks and part names, and refuses one that is not there", () => {
    const sources = [{ name: "wallet.pdf", text: "Ovenna takes a\n fee of “1” percent." }];
    const fact = (quote: string, source = "wallet.pdf (part 2 of 3)") => ({ says: "Fee", source, quote });
    const { proved, unproved } = proveFacts([fact("a fee of 1 percent"), fact("2 percent"), fact("a fee", "other.pdf"), fact("...")], "job", sources);
    expect([proved.length, unproved.length]).toEqual([1, 3]);
  });

  it("gives every source a place before a long one takes the rest, and tells what did not fit", () => {
    const { sources, cut } = shelve([{ name: "book", text: "word word word\n".repeat(60_000) }, { name: "note", text: "short" }]);
    expect(sources).toHaveLength(30);
    expect(sources.at(-1)?.name).toBe("note");
    expect(cut).toEqual([expect.stringMatching(/^book: the first 29 of \d+ parts$/u)]);
  });
});
