import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Blueprint, BlueprintRequest, Craft, CraftAction, CraftRequest, Setup, SetupRequest } from "@venom/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "../src/shared/bridge.ts";
import type { BuildView } from "../src/shared/build-view.ts";
import { Workshop, type WorkshopOptions } from "../src/main/workshop.ts";
import { installsOnComputer } from "../src/main/workshop-choices.ts";
import { computerOf, computerWords, onHere, readSurvey, type Computer } from "../src/main/workshop-computer.ts";
import { stageOf } from "../src/main/workshop-stage.ts";

const usage = { input_tokens: 1, output_tokens: 1, cost_micro_usd: 1 };
const job: Job = { id: "job-1", title: "Poster", description: "Design the concert poster.", folder: null, files: [], notes: [], links: [], understanding: null, tone: 0, last: null, created_at: "2026-12-27T08:00:00.000Z" };
const code = "C:\\Apps\\Code.exe";
const printed = [
  "T|node|24.21.0.0",
  "T|git|2.51.0.1",
  "P|Visual Studio Code|" + code + "|Microsoft.VisualStudioCode",
  "P|Adobe Photoshop 2027|C:\\Adobe\\Photoshop.exe|{1}\\Photoshop.exe",
  "P|Google Chrome|C:\\Chrome\\chrome.exe|Chrome",
  "P|Paint||Microsoft.Paint_8wekyb3d8bbwe!App",
  "P|Uninstall Thing|C:\\x\\un.exe|x",
  "P|Project website||https://example.com",
].join("\r\n");
const computer: Computer = readSurvey(printed);
const setup: Setup = {
  have: ["Adobe Photoshop 2027", "Invented Studio"],
  ways: [
    { name: "In Photoshop", why: "You keep every layer.", program: "adobe photoshop 2027", missing: null },
    { name: "In Inkscape", why: "Sharp at any size.", program: null, missing: "Inkscape" },
    { name: "As code", why: "Drawn by a script.", program: "Visual Studio Code", missing: null },
  ],
  gets: [{ name: "Poster fonts", why: "Better letters.", place: "project" }, { name: "Firefox", why: "A second look.", place: "computer" }],
};
const plan: Blueprint = { kind: "build", name: "Poster", stack: "Photoshop, A2", run: "Open poster.psd", facts: [], parts: [{ name: "Art", result: "Seen", pieces: [{ name: "Sketch", task: "Draw", proof: "Seen", needs: [] }] }], needs: [], remains: [], ideas: [], drop: [] };
const craft = (more: Partial<Craft> = {}): Craft => ({ say: "Working", actions: [], done: null, verdict: null, ...more });
const run = (command: string): CraftAction => ({ kind: "run", command, seconds: 5 });

let home = "";
let views: BuildView[] = [];
let asked: Omit<CraftRequest, "request_id">[] = [];
let prepared: Omit<SetupRequest, "request_id">[] = [];
let planned: Omit<BlueprintRequest, "request_id">[] = [];
let ran: string[] = [];
let opened: { readonly exe: string; readonly args: readonly string[] }[] = [];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "venom-choose-"));
  [views, asked, prepared, planned, ran, opened] = [[], [], [], [], [], []];
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

function open(steps: readonly CraftAction[][], more: Partial<WorkshopOptions> = {}): Workshop {
  return new Workshop({
    kept: join(home, "kept"),
    projects: join(home, "projects"),
    setup: async (ask) => {
      prepared.push(ask);
      return { type: "ready", setup, model: "m", usage };
    },
    computer: async () => computer,
    stage: stageOf({
      place: join(home, "shown"),
      openPath: async (path) => (opened.push({ exe: "usual", args: [path] }), ""),
      openPage: (address) => void opened.push({ exe: "browser", args: [address] }),
      launch: (exe, args) => (opened.push({ exe, args }), { stop: () => undefined }),
    }),
    plan: async (ask) => (planned.push(ask), { type: "planned", blueprint: plan, model: "m", usage }),
    craft: async (ask) => {
      asked.push(ask);
      if (ask.role === "checker") {
        return { type: "crafted", craft: ask.history.length === 0 ? craft({ actions: [run("prove")] }) : craft({ verdict: { passed: true, found: "Seen.", fixes: [] } }), refused: [], model: "m", usage };
      }
      const actions = steps[ask.history.length];
      return { type: "crafted", craft: actions === undefined ? craft({ done: "It is made" }) : craft({ actions }), refused: [], model: "m", usage };
    },
    run: async (command, _signal, options) => {
      ran.push(command);
      options.heard?.("first li");
      options.heard?.("ne\nsecond line\n");
      return { kind: "ran", ran: { command, output: "ok", code: 0, cut: false }, worked: true, summary: "" };
    },
    gather: async () => ({ texts: [], unread: [] }),
    errand: async () => ({ ok: true }),
    look: async () => ({ words: "", pictures: ["QUJD"] }),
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
const results = (): string => asked.filter((ask) => ask.role === "builder").at(-1)?.history.map((step) => step.results).join("\n") ?? "";

describe("what is on her computer", () => {
  it("reads tools and programs of every kind, and leaves noise out", async () => {
    expect(computer.tools).toEqual([{ name: "node", version: "24.21" }, { name: "git", version: "2.51.0.1" }]);
    expect(computer.programs.map((program) => program.name)).toEqual(["Visual Studio Code", "Adobe Photoshop 2027", "Google Chrome", "Paint"]);
    expect(computerWords(computer)).toContain("Adobe Photoshop 2027; Google Chrome; Paint");
    expect(onHere(computer, ["Adobe Photoshop 2027", "node", "Invented Studio"])).toEqual(["Adobe Photoshop 2027", "node 24.21"]);
    let looks = 0;
    const see = computerOf(async () => (looks += 1, { kind: "ran", ran: { command: "", output: printed, code: 0, cut: false }, worked: true, summary: "" }), home);
    await see(new AbortController().signal);
    expect(await see(new AbortController().signal)).toEqual(computer);
    expect(looks).toBe(1);
  });

  it("knows a command that installs on the computer from one that stays in the project", () => {
    for (const command of ["winget install Mozilla.Firefox", "choco install ffmpeg -y", "npm install -g vercel", "npx playwright install", "npx playwright@1.50 install chromium", "Start-Process msiexec -ArgumentList '/i x.msi'", "Install-Module Pester"]) {
      expect(installsOnComputer(command), command).toBe(true);
    }
    for (const command of ["npm install three", "npm install -D playwright", "pnpm add vite", "npm test", "winget list", "node install.js", "npm install --save-dev eslint-plugin-g"]) {
      expect(installsOnComputer(command), command).toBe(false);
    }
  });
});

describe("choosing how the work is made", () => {
  it("asks before it plans, and follows what she chose in the plan and in every step", async () => {
    const shop = open([[{ kind: "show", at: "poster.psd", program: "Adobe Photoshop 2027" }]]);
    await shop.start(job);
    const view = await comes("asking");
    expect(planned).toHaveLength(0);
    expect(prepared[0]?.computer).toContain("Adobe Photoshop 2027");
    expect(view.ask).toMatchObject({ kind: "setup", have: ["Adobe Photoshop 2027"], ways: [{ program: "Adobe Photoshop 2027" }, { missing: "Inkscape" }, {}] });
    expect(shop.choose("other", { way: null, gets: [], front: true }).ok).toBe(false);
    expect(shop.choose(job.id, { way: "In Photoshop", gets: ["Poster fonts"], front: true }).ok).toBe(true);
    expect(shop.choose(job.id, { way: "In Photoshop", gets: [], front: true }).ok).toBe(false);
    const done = await comes("done");
    expect(done).toMatchObject({ ask: null, live: null });
    for (const told of [planned[0]?.computer, asked[0]?.computer]) {
      expect(told).toContain("The way she chose: In Photoshop");
      expect(told).toContain("yes to: Poster fonts. Downloads she said no to: Firefox");
      expect(told).toContain("She wants to watch");
    }
    expect(opened.map(({ exe }) => exe)).toEqual(["powershell.exe", "C:\\Adobe\\Photoshop.exe"]);
    expect(opened[1]?.args[0]).toMatch(/poster\.psd$/u);
  });

  it("stops without planning when she says not now", async () => {
    const shop = open([]);
    await shop.start(job);
    await comes("asking");
    shop.stop(job.id);
    expect((await comes("stopped")).ask).toBeNull();
    expect(planned).toHaveLength(0);
  });

  it("installs nothing on the computer without her yes, and asks only once", async () => {
    const get = (name: string): CraftAction => ({ kind: "get", name, why: "To draw.", command: `winget install ${name}`, seconds: 5 });
    const shop = open([[run("winget install Mozilla.Firefox")], [get("firefox")], [get("Inkscape")], [get("Krita")], [get("Krita")]]);
    await shop.start(job);
    await comes("asking");
    shop.choose(job.id, { way: "In Inkscape", gets: [], front: false });
    await vi.waitFor(() => expect(views.at(-1)?.ask?.kind).toBe("get"), { timeout: 5000 });
    expect(ran).toEqual(["winget install Inkscape"]);
    expect(views.at(-1)?.ask).toMatchObject({ get: { name: "Krita", place: "computer" } });
    shop.choose(job.id, { way: null, gets: [], front: true });
    await comes("done");
    expect(ran).toEqual(["winget install Inkscape", "prove"]);
    expect(results()).toContain("did not run. Use get");
    expect(results()).toContain("She said no to firefox");
    expect(results().match(/She said no to Krita/gu)).toHaveLength(2);
    expect(opened).toHaveLength(0);
  });

  it("writes in her editor in front of her, runs in a window she sees, and shows each step on the page", async () => {
    const content = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`).join("\n");
    const shop = open([[{ kind: "write", path: "src/a.ts", content }, { kind: "edit", path: "src/a.ts", find: "line 40\n", replace: "line forty\n" }, run("npm test")]], { growMs: 40 });
    await shop.start(job);
    await comes("asking");
    shop.choose(job.id, { way: "As code", gets: [], front: true });
    const done = await comes("done");
    expect(await readFile(join(done.folder, "src/a.ts"), "utf8")).toBe(content.replace("line 40\n", "line forty\n"));
    expect(opened.map(({ exe }) => exe)).toEqual(["powershell.exe", code, code, code]);
    expect(opened[2]?.args.at(-1)).toMatch(/a\.ts:1$/u);
    expect(opened[3]?.args.at(-1)).toMatch(/a\.ts:40$/u);
    await vi.waitFor(async () => expect(await readFile(join(home, "shown", "job-1.txt"), "utf8")).toContain("PS> npm test\r\nfirst line\r\nsecond line"));
    const lives = views.flatMap((view) => (view.live === null ? [] : [view.live]));
    expect(lives.some((live) => live.piece === "Sketch" && live.steps.some((step) => step.words === "Write src/a.ts" && step.state === "now"))).toBe(true);
  });

  it("pauses after the step it is on, keeps still, and goes on from the same step", async () => {
    const shop = open([[run("one"), run("two")]], {
      run: async (command) => {
        ran.push(command);
        if (command === "one") {
          expect(shop.hold(job.id, true)).toEqual({ ok: true });
        }
        return { kind: "ran", ran: { command, output: "", code: 0, cut: false }, worked: true, summary: "" };
      },
    });
    await shop.start(job);
    await comes("asking");
    shop.choose(job.id, { way: "In Photoshop", gets: [], front: false });
    await vi.waitFor(() => expect(views.at(-1)?.held).toBe("yes"));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(ran).toEqual(["one"]);
    shop.hold(job.id, false);
    await comes("done");
    expect(ran.slice(0, 2)).toEqual(["one", "two"]);
    expect(views.at(-1)?.held).toBe("no");
    expect(shop.hold(job.id, true).ok).toBe(false);
  });

  it("can be stopped while it is paused", async () => {
    const shop = open([[run("one")]]);
    await shop.start(job);
    await comes("asking");
    shop.hold(job.id, true);
    shop.choose(job.id, { way: "In Photoshop", gets: [], front: false });
    await vi.waitFor(() => expect(views.at(-1)?.held).toBe("yes"));
    shop.stop(job.id);
    expect(await comes("stopped")).toMatchObject({ held: "no" });
    expect(ran).toEqual([]);
  });

  it("works quietly the moment she turns watching off", async () => {
    let shop: Workshop | null = null;
    shop = open([[run("one")], [{ kind: "show", at: "poster.png", program: null }]], {
      run: async (command) => {
        await shop?.front(job.id, false);
        return { kind: "ran", ran: { command, output: "", code: 0, cut: false }, worked: true, summary: "" };
      },
    });
    await shop.start(job);
    await comes("asking");
    shop.choose(job.id, { way: "In Photoshop", gets: [], front: true });
    await comes("done");
    expect(opened.map(({ exe }) => exe)).toEqual(["powershell.exe"]);
    expect(results()).toContain("she is not watching now");
  });
});

describe("opening things in front of her", () => {
  it("gives the project its own editor window and never takes over one she has open", async () => {
    const started: { readonly exe: string; readonly args: readonly string[] }[] = [];
    const editor = computer.programs.find((program) => program.exe === code) ?? null;
    const project = "C:\\VENOM Projects\\Poster";
    const file = `${project}\\src\\main.ts`;
    const stage = stageOf({ place: home, openPath: async () => "", openPage: () => undefined, launch: (exe, args) => (started.push({ exe, args }), { stop: () => undefined }) });
    await stage.begin({ job: "job-1", name: "Poster", folder: project, program: editor });
    stage.file(file, 7, project, editor);
    await stage.show(file, "Visual Studio Code", computer);
    expect(started.filter(({ exe }) => exe === code).map(({ args }) => args)).toEqual([
      ["--new-window", project],
      ["--new-window", project, "--goto", `${file}:7`],
      ["--new-window", project, "--goto", `${file}:1`],
    ]);
  });

  it("never starts something that runs when it only has to show it", async () => {
    const paths: string[] = [];
    const stage = stageOf({ place: home, openPath: async (path) => (paths.push(path), ""), openPage: () => undefined, launch: () => ({ stop: () => undefined }) });
    expect(await stage.show("C:\\p\\setup.exe", null, computer)).toContain("does not open it that way");
    expect(await stage.show("C:\\p\\song.mp3", "Unknown player", computer)).toContain("her usual program");
    expect(paths).toEqual(["C:\\p\\song.mp3"]);
  });
});
