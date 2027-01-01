import { randomUUID } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as rest } from "node:timers/promises";
import { Blueprint, buildLimits, BuildFact, BuildNeed, BuildPart, BuildRemark, type Blocker, type BlockerKind, type BlueprintReply, type BlueprintRequest, type BuildPiece, type Craft, type CraftAction, type CraftReply, type CraftRequest, type CraftStep, type CraftVerdict, type RefusedAction, type Setup, type SetupReply, type SetupRequest } from "@venom/contracts";
import { z } from "zod";
import type { Job } from "../shared/bridge.ts";
import { isBuilding, type BuildAnswer, type BuildAsk, type BuildChoice, type BuildLive, type BuildPaper, type BuildPlan, type BuildState, type BuildView, type KeyStep, type LiveStep, type PlanStage } from "../shared/build-view.ts";
import type { CommandRan, RunOptions } from "./commands.ts";
import { writeJson } from "./jobs-store.ts";
import { actionWords, actOf, Chosen, chosenFrom, computerTold, installsOnComputer, nothingChosen, sameName } from "./workshop-choices.ts";
import { noComputer, onHere, programNamed, type Computer } from "./workshop-computer.ts";
import { FolderRefusal, withoutSecrets, WorkshopFolder } from "./workshop-folder.ts";
import { factsToTell, grow, hearing, herNotes, jobWords, proposalsOf, screenBrief, together, underway } from "./workshop-growth.ts";
import { deafWords, type Listen } from "./workshop-ears.ts";
import type { UseHands } from "./workshop-hands.ts";
import { pieceKey, planPaper, proveFacts, remarksPaper, shelve, type FullSource } from "./workshop-papers.ts";
import { namedPictures, sightOf, type Look } from "./workshop-sight.ts";
import { editorHere, type Stage } from "./workshop-stage.ts";
import { brokenIn, changesOf, changesTold, freshGoing, Going, numberOf, standOf, shareOf, touchedBy, unsureStep, workingOn, type Marks } from "./workshop-standing.ts";

export interface GatheredSources {
  readonly texts: readonly FullSource[];
  readonly unread: readonly string[];
}

export interface WorkshopOptions {
  readonly kept: string;
  readonly projects: string;
  readonly setup: (asked: Omit<SetupRequest, "request_id">, signal: AbortSignal) => Promise<SetupReply>;
  readonly computer: (signal: AbortSignal) => Promise<Computer>;
  readonly stage: Stage;
  readonly plan: (asked: Omit<BlueprintRequest, "request_id">, signal: AbortSignal) => Promise<BlueprintReply>;
  readonly craft: (asked: Omit<CraftRequest, "request_id">, signal: AbortSignal) => Promise<CraftReply>;
  readonly run: (command: string, signal: AbortSignal, options: RunOptions) => Promise<CommandRan>;
  readonly gather: (job: Job) => Promise<GatheredSources>;
  readonly errand: (job: Job) => Promise<BuildAnswer>;
  readonly look: Look;
  readonly hands: UseHands;
  readonly listen?: Listen;
  readonly openPage: (address: string) => void;
  readonly openText: (path: string) => void;
  readonly openFolder: (path: string) => void;
  readonly changed: (view: BuildView) => void;
  readonly working: (on: boolean) => void;
  readonly doctor?: () => Promise<Pick<Blocker, "kind" | "balance"> | null | "failed">;
  readonly blocked?: (job: string, blocker: Pick<Blocker, "kind" | "balance">) => void;
  readonly now?: () => Date;
  readonly waitsMs?: readonly number[];
  readonly beatMs?: number;
  readonly growMs?: number;
}

export const workshopLimits = { builderSteps: 40, checkerSteps: 14, rounds: 4, screenRounds: 2, screenGoals: 8, stuckInARow: 2, handsInARow: 3, dayMs: 5 * 60 * 60 * 1000, recent: 6, older: 700 } as const;

export function planningWords(ms: number, again: number): string {
  const minutes = Math.floor(ms / 60_000);
  const spent = minutes === 0 ? "a big job can take 10 minutes" : `${minutes} ${minutes === 1 ? "minute" : "minutes"} so far`;
  return `Planning the whole job, part by part: ${spent}${again === 0 ? "" : `, try ${again + 1}`}`;
}

const Saved = z.object({
  job: z.string(),
  words: z.string(),
  folder: z.string(),
  blueprint: Blueprint.extend({ facts: z.array(BuildFact), parts: z.array(BuildPart), needs: z.array(BuildNeed), remains: z.array(BuildRemark) }),
  proved: z.array(BuildFact),
  unproved: z.array(BuildFact),
  unread: z.array(z.string()),
  needs: z.array(BuildNeed),
  finished: z.record(z.string(), z.string()),
  stuck: z.record(z.string(), z.string()),
  waits: z.record(z.string(), z.array(z.string())),
  state: z.enum(["ready", "resting", "stopped", "needs", "done"]),
  line: z.string(),
  trouble: z.string().nullable(),
  worked: z.object({ day: z.string(), ms: z.number() }),
  adds: z.array(z.string()).default([]),
  added: z.array(z.string()).default([]),
  dropped: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
  heard: z.array(z.string()).default([]),
  keep: z.string().default(""),
  chosen: Chosen.default(nothingChosen),
  going: z.record(z.string(), Going).default({}),
  broken: z.record(z.string(), z.string()).default({}),
  onScreen: z.boolean().default(false),
  open: z.record(z.string(), z.string()).default({}),
  checked: z.string().nullable().default(null),
  proposals: z.array(z.object({ what: z.string(), why: z.string(), answer: z.enum(["open", "yes", "no"]) })).default([]),
});

type Saved = z.infer<typeof Saved>;
type Outcome = { readonly kind: "passed"; readonly summary: string } | { readonly kind: "needs"; readonly keys: readonly string[] } | { readonly kind: "stuck"; readonly why: string };

interface Doing {
  readonly job: string;
  piece: string;
  began: number;
  steps: LiveStep[];
  printed: string;
  hands: string | null;
  share: number;
}

interface Question {
  readonly job: string;
  readonly ask: BuildAsk;
  readonly settle: (choice: BuildChoice) => void;
}

interface Hold {
  readonly over: Promise<void>;
  readonly go: () => void;
  waiting: boolean;
}

interface Site {
  readonly computer: Computer;
  readonly saved: Saved;
  readonly folder: WorkshopFolder;
}

interface Carried {
  readonly results: string;
  readonly worked: boolean;
  readonly proved: boolean;
  readonly asked: readonly string[];
  readonly pictures: readonly string[];
}

interface Acted {
  readonly words: string;
  readonly worked: boolean;
  readonly asked: string | null;
  readonly pictures?: readonly string[];
}

interface Spot {
  readonly key: string;
  readonly at: number;
  readonly part: string;
  readonly piece: BuildPiece;
}

class Pause extends Error {
  readonly state: "resting" | "stopped";

  constructor(state: "resting" | "stopped", words: string) {
    super(words);
    this.state = state;
  }
}

const clip = (text: string, limit: number): string => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);
const dayOf = (now: Date): string => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
const defaultWaits = [10_000, 30_000, 90_000, 180_000] as const;
const smaller: CraftStep = { say: "The last answer did not arrive whole", results: "Make this step smaller: fewer or shorter files in one answer." };
const stoppedWords = "Stopped. Everything finished is kept";
const backStep: CraftStep = {
  say: "I come back to this job after a break",
  results: "She may have used the program while VENOM was away: something may be deleted, moved, renamed, closed or changed. First look once at the program itself, and bring it to the front when it is not there. Compare it with what the finished pieces and your own steps say you left. When it is as you left it, go on at once from the next open thing. When something the job needs is missing or broken, put back only that, in one goal, and then go on with this piece in the same way as before. Keep a change of hers that does not harm the job, and build on it. When the whole project is gone, make it again from what the finished pieces say, and go on. Never start the job from the beginning because the screen looks different, never make a second project while the first one still exists, and never stop only because something changed. Name in done what you put back.",
};
const handsFailedWords = (times: number): string => `VENOM's hands failed ${times} ${times === 1 ? "time" : "times"} in a row on this piece. After ${workshopLimits.handsInARow} VENOM leaves the piece. Never give them this goal again: reach the result in a truly different way, such as another door into the program, its direct address, or a file you make yourself and only bring in.`;
const addingWords = "Putting what you added into the plan";
const closedWords = "VENOM was closed while it worked. Everything up to the last step is kept";
const askFirst = "That puts something on her computer itself, so it did not run.";
const pulseMs = 250;
const shareMost = 0.9;
const liveMs = 50;
const printedRoom = 4000;
const printedLines = 5;
const shownSteps = 3;
const growSteps = 20;
const resultsRoom = buildLimits.results - 1200;
const restWords = "VENOM worked five hours today. Start it again to go on.";
const firmBlockers: ReadonlySet<BlockerKind> = new Set(["key", "credit", "company"]);
const blockedWords: Record<BlockerKind, string> = {
  key: "My key to the thinking models does not work any more. Everything finished is kept. Give my brain a new key, then go on.",
  credit: "My thinking credit is used up. Everything finished is kept. Add credit, then go on.",
  company: "This network stops me from reaching the thinking models. Everything finished is kept.",
  offline: "The internet is gone. Everything finished is kept. Go on when it is back.",
  brain: "My brain is not running. Everything finished is kept. Start it, then go on.",
  models: "The thinking models do not answer right now. Everything finished is kept. Go on in a moment.",
};
const lostWords = "VENOM's thinking did not answer several times in a row. Everything finished is kept. Start it again in a moment.";
const stuckWords = "Two pieces in a row could not be solved, so VENOM stopped before wasting more. Everything finished is kept.";

export function percentWith({ parts }: Pick<BuildView, "parts">, share: number): number {
  const total = parts.reduce((sum, part) => sum + part.total, 0);
  const done = parts.reduce((sum, part) => sum + part.done, 0);
  return total === 0 ? 0 : Math.floor(((Math.min(done, total - 1) + share * shareMost) / total) * 100);
}

function folderName(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 60).trim();
  return clean === "" ? "Project" : clean;
}

function notesOf(job: Job): string {
  const known = job.understanding;
  const read = known === null ? [] : [`Goal: ${known.goal}`, `She gets: ${known.deliverable}`, ...known.steps.map((step, index) => `Step ${index + 1}: ${step}`), ...known.files.map((file) => `${file.name}: ${file.about} ${file.points.join("; ")}`)];
  return clip([...job.notes.map((note) => `Her note: ${note}`), ...read].join("\n"), buildLimits.notes);
}

function echoOf(actions: readonly CraftAction[], most: number): Set<CraftAction> {
  const shown = new Set<CraftAction>();
  let room = most;
  for (const action of actions) {
    if (action.kind === "write" && action.content.length <= room) {
      room -= action.content.length;
      shown.add(action);
    }
  }
  return shown;
}

export function remember(history: readonly CraftStep[]): CraftStep[] {
  const kept = history.slice(-buildLimits.history);
  return kept.map((step, index) => (index < kept.length - workshopLimits.recent ? { say: step.say, results: clip(step.results, workshopLimits.older) } : step));
}

export class Workshop {
  readonly #options: WorkshopOptions;
  readonly #views = new Map<string, BuildView>();
  readonly #loaded: Promise<void>;
  #turn = 0;
  #shown = 0;
  #busy: { readonly job: string; readonly abort: AbortController } | null = null;
  #live: Site | null = null;
  #early: string[] = [];
  readonly #small = new Set<string>();
  #question: Question | null = null;
  #waited = 0;
  #back = false;
  #doing: Doing | null = null;
  #held: Hold | null = null;
  #stage: PlanStage | null = null;
  #pulse: NodeJS.Timeout | null = null;
  #saving: Promise<void> = Promise.resolve();

  constructor(options: WorkshopOptions) {
    this.#options = options;
    this.#loaded = this.#load();
  }

  async views(): Promise<readonly BuildView[]> {
    await this.#loaded;
    return [...this.#views.values()];
  }

  async start(job: Job): Promise<BuildAnswer> {
    return this.#launch(job, "work");
  }

  async press(job: Job): Promise<BuildAnswer> {
    await this.#loaded;
    return this.#launch(job, this.#small.has(job.id) || (await this.#site(job.id)) !== null ? "work" : "plan");
  }

  async plan(job: string): Promise<BuildPlan | null> {
    await this.#loaded;
    const saved = (this.#live?.saved.job === job ? this.#live : await this.#site(job))?.saved;
    if (saved === undefined) {
      return null;
    }
    const stateOf = (key: string): BuildPlan["parts"][number]["pieces"][number]["state"] => (saved.finished[key] !== undefined ? "done" : saved.stuck[key] !== undefined ? "stuck" : (saved.going[key]?.step ?? 0) > 0 ? "now" : "next");
    const spots = this.#spots(saved);
    return {
      name: saved.blueprint.name,
      stack: saved.blueprint.stack,
      parts: saved.blueprint.parts.flatMap((part, index) => {
        const pieces = spots.filter((spot) => spot.at === index).map(({ key, piece }) => ({ name: piece.name, task: piece.task, state: stateOf(key) }));
        return pieces.length === 0 ? [] : [{ name: part.name, result: part.result, pieces }];
      }),
      needs: saved.needs.map((need) => need.name),
      remains: saved.blueprint.remains,
    };
  }

  async #launch(job: Job, aim: "plan" | "work"): Promise<BuildAnswer> {
    await this.#loaded;
    if (this.#busy !== null) {
      return this.#busy.job === job.id ? { ok: true } : { ok: false, reason: `VENOM is working on ${this.#views.get(this.#busy.job)?.name ?? "another job"}. Stop it or let it finish first.` };
    }
    const abort = new AbortController();
    this.#busy = { job: job.id, abort };
    this.#stage = null;
    this.#options.working(true);
    void this.#work(job, aim, abort.signal)
      .catch((error: unknown) => {
        console.error("[venom] the workshop stopped unexpectedly", error);
        this.#fall(job, "Something unexpected stopped the work. Everything finished is kept. Start it again.");
      })
      .finally(() => {
        const late = !abort.signal.aborted && this.#live?.saved.state === "done" && this.#live.saved.adds.length > 0;
        this.#busy = null;
        this.#live = null;
        this.#early = [];
        this.#question = null;
        this.#release();
        this.#rest(job.id);
        this.#options.working(false);
        if (late) {
          void this.start(job);
        }
      });
    return { ok: true };
  }

  async add(job: Job, said: string): Promise<BuildAnswer> {
    await this.#loaded;
    const words = said.trim().slice(0, buildLimits.adding);
    if (words === "") {
      return { ok: false, reason: "Write what VENOM should add." };
    }
    if (this.#busy?.job === job.id && this.#live === null) {
      this.#early.push(words);
      return { ok: true };
    }
    const site = this.#busy?.job === job.id ? this.#live : await this.#site(job.id);
    if (site === null) {
      return { ok: false, reason: "Start this job first. Then you can add to it at any time." };
    }
    const { saved } = site;
    saved.adds.push(words);
    if (this.#busy !== null || saved.state === "stopped" || saved.state === "resting") {
      const busy = this.#busy?.job === job.id;
      await this.#keep(site);
      this.#show(saved, busy ? (this.#views.get(job.id)?.state ?? "building") : saved.state, busy ? "Heard. VENOM adds it after the piece it is working on" : "Kept. VENOM adds it when this job goes on");
      return { ok: true };
    }
    await this.#keep(site);
    return this.#launch(job, saved.state === "ready" ? "plan" : "work");
  }

  async answer(job: Job, what: string, yes: boolean): Promise<BuildAnswer> {
    await this.#loaded;
    while (this.#busy?.job === job.id && this.#live === null) {
      await rest(liveMs);
    }
    const site = this.#busy?.job === job.id ? this.#live : await this.#site(job.id);
    const proposal = site?.saved.proposals.find((idea) => idea.what === what && idea.answer === "open");
    if (site === null || proposal === undefined) {
      return { ok: false, reason: "That proposal is already answered." };
    }
    const { saved } = site;
    saved.proposals = saved.proposals.map((idea) => (idea === proposal ? { ...idea, answer: yes ? "yes" : "no" } : idea));
    await this.#keep(site);
    if (yes) {
      return this.add(job, `Yes, add what you proposed: ${proposal.what} ${proposal.why}`);
    }
    const shown = this.#views.get(job.id);
    this.#show(saved, shown?.state ?? saved.state, shown?.line ?? saved.line);
    return { ok: true };
  }

  choose(job: string, choice: BuildChoice | null): BuildAnswer {
    const question = this.#question;
    if (question?.job !== job || choice === null) {
      return { ok: false, reason: "That question is already answered." };
    }
    this.#question = null;
    question.settle(choice);
    return { ok: true };
  }

  async front(job: string, front: boolean): Promise<BuildAnswer> {
    await this.#loaded;
    const site = this.#busy?.job === job ? this.#live : await this.#site(job);
    if (site === null) {
      return { ok: false, reason: "Start this job first." };
    }
    site.saved.chosen = { ...site.saved.chosen, front };
    await this.#keep(site);
    if (this.#live === site) {
      if (front) {
        await this.#stand(site);
      } else {
        this.#options.stage.end();
      }
    }
    this.#beat(job);
    return { ok: true };
  }

  hold(job: string, on: boolean): BuildAnswer {
    if (this.#busy?.job !== job) {
      return { ok: false, reason: "VENOM is not working on that job now." };
    }
    if (!on) {
      this.#release();
    } else if (this.#held === null) {
      let go = (): void => undefined;
      const over = new Promise<void>((resolve) => {
        go = resolve;
      });
      this.#held = { over, go, waiting: false };
    }
    this.#beat(job);
    return { ok: true };
  }

  get busy(): boolean {
    return this.#busy !== null;
  }

  async state(job: string): Promise<BuildState | null> {
    await this.#loaded;
    return this.#views.get(job)?.state ?? null;
  }

  stop(job?: string): void {
    if (this.#busy !== null && (job === undefined || job === this.#busy.job)) {
      this.#busy.abort.abort();
    }
  }

  async forget(job: string): Promise<void> {
    this.stop(job);
    this.#views.delete(job);
    this.#small.delete(job);
    await rm(this.#file(job), { force: true }).catch(() => undefined);
    await rm(this.#marksFile(job), { force: true }).catch(() => undefined);
  }

  async open(job: string, what: BuildPaper): Promise<void> {
    const site = await this.#site(job);
    if (site === null) {
      return;
    }
    if (what === "folder") {
      this.#options.openFolder(site.folder.root);
      return;
    }
    this.#options.openText(join(site.folder.root, what === "plan" ? "VENOM plan.md" : "VENOM remarks.md"));
  }

  async key(job: Job, key: string, step: KeyStep): Promise<BuildAnswer> {
    const site = await this.#site(job.id);
    const need = site?.saved.needs.find((wanted) => wanted.key === key);
    if (site === null || need === undefined) {
      return { ok: false, reason: "VENOM no longer needs that key." };
    }
    if (step === "page") {
      this.#options.openPage(need.page);
      return { ok: true };
    }
    if (step === "place") {
      await site.folder.makePlace(need);
      this.#options.openText(site.folder.env);
      return { ok: true };
    }
    if (!(await site.folder.keys()).ready.has(key)) {
      return { ok: false, reason: `The place for ${need.name} is still empty. Paste it after ${key}= in the file, save the file, then press again.` };
    }
    if (this.#busy === null) {
      return this.start(job);
    }
    this.#show(site.saved, this.#views.get(job.id)?.state ?? "building", `${need.name} is in place`);
    return { ok: true };
  }

  #file(job: string): string {
    return join(this.#options.kept, `${job.replace(/[^\w-]/gu, "")}.json`);
  }

  #marksFile(job: string): string {
    return this.#file(job).replace(/\.json$/u, ".marks");
  }

  async #marked(job: string): Promise<Marks | null> {
    try {
      const read = z.record(z.string(), z.string()).safeParse(JSON.parse(await readFile(this.#marksFile(job), "utf8")));
      return read.success ? read.data : null;
    } catch {
      return null;
    }
  }

  async #mark({ saved, folder }: Site): Promise<void> {
    await writeJson(this.#marksFile(saved.job), await folder.marks()).catch((error: unknown) => console.warn("[venom] could not remember the state of the project files", error));
  }

  async #load(): Promise<void> {
    for (const file of await readdir(this.#options.kept).catch(() => [])) {
      const saved = file.endsWith(".json") ? await this.#read(join(this.#options.kept, file)) : null;
      if (saved !== null) {
        this.#views.set(saved.job, await this.#viewOf(saved, saved.state, saved.line));
      }
    }
  }

  async #read(file: string): Promise<Saved | null> {
    const text = await readFile(file, "utf8").catch(() => "");
    try {
      const parsed = Saved.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async #site(job: string): Promise<Site | null> {
    const saved = await this.#read(this.#file(job));
    return saved === null ? null : { saved, folder: new WorkshopFolder(saved.folder), computer: noComputer };
  }

  #keep(site: Site): Promise<void> {
    this.#saving = this.#saving.catch(() => undefined).then(() => this.#store(site));
    return this.#saving;
  }

  #note({ saved }: Site): Promise<void> {
    this.#saving = this.#saving.catch(() => undefined).then(() => writeJson(this.#file(saved.job), saved));
    return this.#saving;
  }

  async #store({ saved, folder }: Site): Promise<void> {
    await writeJson(this.#file(saved.job), saved);
    const facts = { proved: saved.proved, unproved: saved.unproved };
    await writeFile(join(folder.root, "VENOM plan.md"), planPaper(saved.blueprint, facts, new Map(Object.entries(saved.finished)), new Map(Object.entries(saved.stuck)), saved.unread, new Set(saved.dropped)), "utf8").catch(() => undefined);
  }

  async #viewOf(saved: Saved, state: BuildState, line: string): Promise<BuildView> {
    const spots = this.#spots(saved);
    const total = spots.length;
    const done = spots.filter((spot) => saved.finished[spot.key] !== undefined).length;
    const share = done === total ? 0 : Math.max(0, ...spots.flatMap((spot) => (saved.finished[spot.key] === undefined ? [saved.going[spot.key]?.share ?? 0] : [])));
    const { ready } = await new WorkshopFolder(saved.folder).keys();
    const asked = new Set(Object.values(saved.waits).flat());
    return {
      job: saved.job,
      name: saved.blueprint.name,
      state,
      percent: total === 0 ? 0 : Math.floor(((done + share * shareMost) / total) * 100),
      line,
      folder: saved.folder,
      facts: saved.proved.length,
      unproved: saved.unproved.length,
      parts: saved.blueprint.parts.flatMap((part, index) => {
        const wanted = spots.filter((spot) => spot.at === index);
        return wanted.length === 0 ? [] : [{ name: part.name, result: part.result, done: wanted.filter((spot) => saved.finished[spot.key] !== undefined).length, total: wanted.length }];
      }),
      need: saved.needs.find((need) => asked.has(need.key) && !ready.has(need.key)) ?? null,
      remarks: state === "done" ? this.#remarks(saved) : [],
      trouble: saved.trouble,
      live: null,
      held: "no",
      stage: null,
      ask: null,
      stand: standOf(spots.map((spot) => ({ key: spot.key, name: spot.piece.name })), saved.finished, saved.going, saved.checked),
      ideas: saved.proposals.flatMap(({ what, why, answer }) => (answer === "open" ? [{ what, why }] : [])),
    };
  }

  #show(saved: Saved, state: BuildState, line: string): void {
    this.#turn += 1;
    const turn = this.#turn;
    void this.#viewOf(saved, state, clip(line, buildLimits.says)).then((view) => {
      if (turn < this.#shown) {
        return;
      }
      this.#shown = turn;
      this.#publish(view);
    });
  }

  #publish(view: BuildView): void {
    const doing = this.#doing?.job === view.job ? this.#doing : null;
    const live: BuildLive | null = doing === null ? null : { piece: doing.piece, began: doing.began, steps: doing.steps, printed: doing.printed, front: this.#live?.saved.chosen.front ?? true, hands: doing.hands };
    const held = this.#held === null || this.#busy?.job !== view.job ? "no" : this.#held.waiting ? "yes" : "soon";
    const fresh: BuildView = { ...view, percent: Math.max(view.percent, percentWith(view, doing?.share ?? 0)), live, held, stage: view.state === "planning" ? this.#stage : null, ask: this.#question?.job === view.job ? this.#question.ask : null };
    this.#views.set(view.job, fresh);
    this.#options.changed(fresh);
  }

  #beat(job: string): void {
    this.#pulse ??= setTimeout(() => {
      this.#pulse = null;
      const view = this.#views.get(job);
      if (view !== undefined) {
        this.#publish(view);
      }
    }, pulseMs);
  }

  #release(): void {
    this.#held?.go();
    this.#held = null;
  }

  async #hold(job: string, signal: AbortSignal): Promise<void> {
    while (this.#held !== null) {
      const held = this.#held;
      const asked = this.#now().getTime();
      held.waiting = true;
      this.#beat(job);
      let leave = (): void => undefined;
      const stopped = new Promise<void>((resolve) => {
        leave = resolve;
        signal.addEventListener("abort", leave, { once: true });
        if (signal.aborted) {
          leave();
        }
      });
      await Promise.race([held.over, stopped]);
      signal.removeEventListener("abort", leave);
      if (this.#doing !== null) {
        this.#doing.began += Math.max(0, this.#now().getTime() - asked);
      }
      if (signal.aborted) {
        throw new Pause("stopped", stoppedWords);
      }
      this.#back = true;
      this.#beat(job);
    }
  }

  #still(): void {
    if (this.#pulse !== null) {
      clearTimeout(this.#pulse);
      this.#pulse = null;
    }
    this.#doing = null;
  }

  #rest(job: string): void {
    this.#still();
    const view = this.#views.get(job);
    if (view !== undefined && (view.live !== null || view.ask !== null)) {
      this.#publish(view);
    }
  }

  #handed(job: string, task: string | null): void {
    if (this.#doing !== null) {
      this.#doing.hands = task;
      this.#beat(job);
    }
  }

  #went(job: string, share: number): void {
    if (this.#doing !== null && share > this.#doing.share) {
      this.#doing.share = share;
      this.#beat(job);
    }
  }

  #tick(index: number, state: LiveStep["state"]): void {
    if (this.#doing !== null) {
      this.#doing.steps = this.#doing.steps.map((step, at) => (at === index ? { ...step, state } : step));
      this.#beat(this.#doing.job);
    }
  }

  #hear(secrets: readonly string[]): { readonly take: (text: string) => void; readonly end: () => void } {
    let raw = "";
    let told = "";
    const tellLines = (last: boolean) => {
      const ready = last ? raw : raw.slice(0, raw.lastIndexOf("\n") + 1);
      raw = raw.slice(ready.length);
      if (ready !== "") {
        const clean = withoutSecrets(ready.replace(/\r\n?/gu, "\n"), secrets);
        this.#options.stage.print(clean);
        told = `${told}${clean}`.slice(-printedRoom);
        if (this.#doing !== null) {
          this.#doing.printed = told.trimEnd().split("\n").slice(-printedLines).join("\n");
          this.#beat(this.#doing.job);
        }
      }
    };
    return {
      take: (text) => {
        raw += text;
        tellLines(false);
      },
      end: () => tellLines(true),
    };
  }

  async #ask(job: string, ask: BuildAsk, show: (state: BuildState, line: string) => void, signal: AbortSignal): Promise<BuildChoice> {
    let leave = (): void => undefined;
    const answered = new Promise<BuildChoice>((resolve, reject) => {
      this.#question = { job, ask, settle: resolve };
      leave = () => reject(new Pause("stopped", stoppedWords));
      signal.addEventListener("abort", leave, { once: true });
      if (signal.aborted) {
        leave();
      }
    });
    const asked = this.#now().getTime();
    show("asking", ask.kind === "setup" ? "Choose how you want this made" : `May I install ${ask.get.name}?`);
    try {
      return await answered;
    } finally {
      this.#waited += Math.max(0, this.#now().getTime() - asked);
      this.#question = null;
      signal.removeEventListener("abort", leave);
    }
  }

  async #stand({ saved, computer, folder }: Site): Promise<void> {
    if (saved.chosen.front) {
      await this.#options.stage.begin({ job: saved.job, name: saved.blueprint.name, folder: folder.root, program: this.#editor(saved, computer) }).catch((error: unknown) => console.warn("[venom] could not show the work", error));
    }
  }

  #editor(saved: Saved, computer: Computer): ReturnType<typeof programNamed> {
    return saved.chosen.way === "" ? editorHere(computer) : programNamed(computer, saved.chosen.program);
  }

  #planning(job: Job, at: PlanStage["at"], line: string): void {
    if (this.#stage?.at !== at) {
      this.#stage = { at, began: Date.now() };
    }
    this.#tell(job, "planning", line);
  }

  #tell(job: Job, state: BuildState, line: string, trouble: string | null = null): void {
    const view: BuildView = { job: job.id, name: job.title, state, percent: 0, line, folder: "", facts: 0, unproved: 0, parts: [], need: null, remarks: [], trouble, ideas: [], live: null, held: "no", stage: null, ask: null, stand: null };
    this.#publish(view);
  }

  #fall(job: Job, trouble: string): void {
    const view = this.#views.get(job.id);
    if (view === undefined || !isBuilding(view)) {
      return;
    }
    const fallen: BuildView = { ...view, state: "stopped", line: trouble, trouble };
    this.#views.set(job.id, fallen);
    this.#options.changed(fallen);
  }

  async #work(job: Job, aim: "plan" | "work", signal: AbortSignal): Promise<void> {
    const known = await this.#site(job.id);
    if (known !== null && aim === "plan" && known.saved.adds.length > 0) {
      this.#show(known.saved, "planning", addingWords);
    }
    if (known !== null && aim === "work") {
      this.#show(known.saved, "building", known.saved.state === "ready" ? "Starting the work" : "Going on from where it stopped");
    }
    const site = known === null ? await this.#begin(job, aim, signal) : { ...known, computer: await this.#options.computer(signal).catch(() => noComputer) };
    if (site === null) {
      return;
    }
    const { saved } = site;
    this.#live = site;
    saved.notes = [...job.notes];
    saved.adds.push(...this.#early.splice(0));
    saved.trouble = null;
    if (aim === "plan") {
      await this.#settle(site, signal);
      return;
    }
    const going = known !== null && known.saved.state !== "ready";
    saved.stuck = {};
    saved.checked = null;
    saved.state = "stopped";
    saved.line = closedWords;
    await this.#note(site);
    if (known === null) {
      this.#show(saved, "building", "Starting the work");
    }
    let sure = !going;
    try {
      await this.#stand(site);
      if (going) {
        await this.#recheck(site, signal);
        this.#back = true;
        sure = true;
      }
      await this.#build(site, signal);
    } catch (error) {
      if (!(error instanceof Pause)) {
        saved.state = "stopped";
        saved.line = saved.trouble = "Something unexpected stopped the work. Everything finished is kept. Start it again.";
        await this.#keep(site);
        throw error;
      }
      saved.state = error.state;
      saved.line = error.message;
      saved.trouble = signal.aborted ? null : error.message;
      if (sure) {
        await this.#mark(site);
      }
      await this.#keep(site);
      this.#still();
      this.#show(saved, saved.state, saved.line);
    }
  }

  async #settle(site: Site, signal: AbortSignal): Promise<void> {
    const { saved } = site;
    const ready = (): string => {
      const pieces = this.#spots(saved).length;
      return `The plan is ready: ${pieces} ${pieces === 1 ? "piece" : "pieces"} of work. Read it, change it if you want, then start`;
    };
    try {
      await this.#grow(site, signal, "planning");
      saved.line = ready();
    } catch (error) {
      if (!(error instanceof Pause)) {
        throw error;
      }
      saved.line = signal.aborted ? ready() : error.message;
      saved.trouble = signal.aborted ? null : error.message;
    }
    saved.state = "ready";
    await this.#mark(site);
    await this.#keep(site);
    this.#show(saved, "ready", saved.line);
  }

  async #recheck(site: Site, signal: AbortSignal): Promise<void> {
    const { saved, folder } = site;
    this.#show(saved, "building", "Looking at where I stopped");
    const [before, now] = await Promise.all([this.#marked(saved.job), folder.marks()]);
    const mine = new Set(Object.values(saved.going).flatMap((going) => going.touching));
    const changes = before === null ? null : changesOf(before, now).filter((change) => !mine.has(change.path));
    if (changes?.length === 0) {
      saved.checked = "I checked the files. Nothing changed since I stopped.";
      await this.#note(site);
      return;
    }
    for (const going of Object.values(saved.going)) {
      going.looked = null;
    }
    const spots = this.#spots(saved);
    const finished = new Set(spots.filter((spot) => saved.finished[spot.key] !== undefined).map((spot) => spot.key));
    const seen = changes === null ? "VENOM does not know how the files stood when it stopped." : `Files that are not as VENOM left them: ${changesTold(changes)}.`;
    const open = spots.find((spot) => saved.finished[spot.key] === undefined && (saved.going[spot.key]?.step ?? 0) > 0);
    if (open !== undefined) {
      saved.going[open.key]?.history.push({ say: "VENOM stopped here and goes on now", results: `${seen} Look at them before you go on. When she changed something herself, keep what she wants.` });
    }
    const count = changes === null ? "I did not know how the files stood" : `${changes.length} ${changes.length === 1 ? "file is" : "files are"} not as I left ${changes.length === 1 ? "it" : "them"}`;
    if (finished.size === 0) {
      saved.checked = `${count}. I look at ${changes?.length === 1 ? "it" : "them"} before I go on.`;
      await this.#note(site);
      return;
    }
    this.#doing = { job: saved.job, piece: "Checking the finished work", began: Date.now(), steps: [], printed: "", hands: null, share: 0 };
    this.#options.stage.print("\nChecking that the finished work still works\n");
    const verdict = await this.#checker(site, { key: "check", at: -1, part: "Going on after a stop", piece: { name: "Checking the finished work", task: clip(`${seen} Prove that every piece in the list of finished pieces still really works: run the project's build and tests, and look at what the files above touch. A change she made herself is not a fault as long as the piece still does its task. Do not judge pieces that are not finished yet. In fixes, write one line for each finished piece that is broken or missing, and begin it with the number of the piece as the list gives it, such as 1.2: what is broken.`, buildLimits.task), proof: "The build and the tests of the finished pieces pass, and what they made is there.", needs: [] } }, signal);
    const { broken, loose } = brokenIn(verdict, finished);
    for (const [key, why] of broken) {
      delete saved.finished[key];
      delete saved.going[key];
      saved.broken[key] = clip(`This piece was finished, but it no longer works. Repair it.\n${why}`, buildLimits.feedback);
    }
    if (!verdict.passed && broken.size === 0) {
      const first = spots.find((spot) => saved.finished[spot.key] === undefined);
      if (first !== undefined) {
        saved.broken[first.key] = clip([`Found when VENOM went on after a stop: ${verdict.found}`, ...loose].join("\n"), buildLimits.feedback);
      }
    }
    const names = spots.filter((spot) => broken.has(spot.key)).map((spot) => spot.piece.name).join(", ");
    saved.checked = clip(verdict.passed ? `${count}. The finished work still works.` : broken.size === 0 ? `${count}. I could not prove all the finished work again, so I look at that first.` : `${count}. No longer working, so I repair it first: ${names}.`, buildLimits.says);
    await this.#keep(site);
  }

  async #begin(job: Job, aim: "plan" | "work", signal: AbortSignal): Promise<Site | null> {
    if (this.#small.has(job.id)) {
      await this.#errand(job);
      return null;
    }
    this.#planning(job, 0, "Reading everything you gave, in full");
    const gathered = await this.#options.gather(job);
    if (signal.aborted) {
      this.#tell(job, "stopped", "Stopped before the plan was ready");
      return null;
    }
    const shelf = shelve(gathered.texts);
    this.#planning(job, 1, "Looking at what is on your computer");
    const computer = await this.#options.computer(signal).catch(() => noComputer);
    const chosen = await this.#prepare(job, computer, signal);
    if (chosen === null) {
      this.#tell(job, "stopped", "Stopped before the plan was ready");
      return null;
    }
    const began = Date.now();
    let again = 0;
    const plan = (): void => {
      if (!signal.aborted) {
        this.#planning(job, 3, planningWords(Date.now() - began, again));
      }
    };
    plan();
    const beat = setInterval(plan, this.#options.beatMs ?? 30_000);
    const planned = await this.#patiently(signal, (tries) => {
      again = tries;
      plan();
      return this.#options.plan({ job: job.description.slice(0, buildLimits.job), notes: notesOf(job), sources: shelf.sources, adding: null, computer: computerTold(computer, chosen) }, signal);
    }).finally(() => clearInterval(beat)).catch((error: unknown) => {
      if (error instanceof Pause) {
        this.#tell(job, "stopped", error.message, signal.aborted ? null : error.message);
        return null;
      }
      throw error;
    });
    if (planned === null) {
      return null;
    }
    const { blueprint } = planned;
    if (blueprint.kind === "errand" || blueprint.parts.length === 0) {
      if (aim === "plan") {
        this.#small.add(job.id);
        this.#tell(job, "ready", "This is one small thing on your screen, so it needs no plan. Start, and I do it");
      } else {
        await this.#errand(job);
      }
      return null;
    }
    const { proved, unproved } = proveFacts(blueprint.facts, [job.description, ...job.notes].join("\n"), gathered.texts);
    const root = join(this.#options.projects, `${folderName(blueprint.name)} ${randomUUID().slice(0, 4)}`);
    const folder = new WorkshopFolder(root);
    await folder.prepare();
    for (const [index, source] of gathered.texts.entries()) {
      await folder.write(`docs/sources/${String(index + 1).padStart(2, "0")} ${folderName(source.name)}.txt`, source.text);
    }
    const site: Site = {
      computer,
      folder,
      saved: {
        job: job.id,
        words: job.description.slice(0, buildLimits.job),
        folder: root,
        blueprint,
        proved: [...proved],
        unproved: [...unproved],
        unread: [...gathered.unread, ...shelf.cut],
        needs: [...blueprint.needs],
        finished: {},
        stuck: {},
        waits: {},
        state: "stopped",
        line: "The plan is ready",
        trouble: null,
        worked: { day: dayOf(this.#now()), ms: 0 },
        adds: [],
        added: [],
        dropped: [],
        notes: [...job.notes],
        heard: [],
        keep: "",
        chosen,
        going: {},
        broken: {},
        onScreen: false,
        open: {},
        checked: null,
        proposals: proposalsOf(blueprint),
      },
    };
    await this.#keep(site);
    return site;
  }

  async #errand(job: Job): Promise<void> {
    const sent = await this.#options.errand(job);
    this.#tell(job, sent.ok ? "done" : "stopped", sent.ok ? "This one is done on your screen, not in the workshop" : sent.reason, sent.ok ? null : sent.reason);
  }

  async #prepare(job: Job, computer: Computer, signal: AbortSignal): Promise<Chosen | null> {
    this.#planning(job, 2, "Thinking of the best ways to make this");
    const reply = signal.aborted ? null : await this.#options.setup({ job: job.description.slice(0, buildLimits.job), notes: notesOf(job), computer: computerTold(computer, nothingChosen).split("\n").slice(0, 2).join("\n") }, signal).catch(() => null);
    if (signal.aborted) {
      return null;
    }
    if (reply?.type !== "ready" || reply.setup.ways.length === 0) {
      return nothingChosen;
    }
    const setup: Setup = { ...reply.setup, ways: reply.setup.ways.map((way) => ({ ...way, program: programNamed(computer, way.program)?.name ?? null })) };
    return this.#ask(job.id, { kind: "setup", have: onHere(computer, setup.have), ways: setup.ways, gets: setup.gets }, (state, line) => this.#tell(job, state, line), signal).then(
      (choice) => chosenFrom(setup, choice),
      () => null,
    );
  }

  async #build(site: Site, signal: AbortSignal): Promise<void> {
    const { saved, folder } = site;
    let stuckInARow = 0;
    for (;;) {
      await this.#hold(saved.job, signal);
      await this.#grow(site, signal);
      const { ready } = await folder.keys();
      const spots = this.#spots(saved);
      const open = spots.filter((spot) => saved.finished[spot.key] === undefined && saved.stuck[spot.key] === undefined);
      const spot = open.find((wanted) => this.#missing(saved, wanted, ready).length === 0);
      if (spot === undefined) {
        for (const waiting of open) {
          saved.waits[waiting.key] = this.#missing(saved, waiting, ready);
        }
        await this.#end(site, open.length > 0);
        return;
      }
      delete saved.waits[spot.key];
      const outcome = await this.#piece(site, spot, signal);
      if (outcome.kind === "passed") {
        saved.finished[spot.key] = outcome.summary;
        stuckInARow = 0;
        await this.#mark(site);
      } else if (outcome.kind === "needs") {
        saved.waits[spot.key] = [...outcome.keys];
      } else {
        saved.stuck[spot.key] = outcome.why;
        stuckInARow += 1;
      }
      await this.#keep(site);
      if (stuckInARow === workshopLimits.stuckInARow) {
        throw new Pause("stopped", stuckWords);
      }
    }
  }

  async #grow(site: Site, signal: AbortSignal, state: BuildState = "building"): Promise<void> {
    const { saved } = site;
    for (let batch = together(saved.adds); batch.length > 0; batch = together(saved.adds)) {
      const adding = batch.join("\n\n");
      this.#show(saved, state, addingWords);
      const { blueprint } = await this.#patiently(signal, () => this.#options.plan({ job: jobWords(saved.words, saved.added), notes: herNotes(saved), sources: [], adding: { words: adding, plan: underway(saved) }, computer: computerTold(site.computer, saved.chosen) }, signal));
      const parts = grow(saved, blueprint, adding, saved.words);
      saved.adds.splice(0, batch.length);
      saved.added.push(...batch);
      await this.#keep(site);
      this.#show(saved, state, parts.length === 0 ? "Heard. The coming work follows it" : `Added to the plan: ${parts.map((part) => part.name).join(", ")}`);
    }
  }

  async #end(site: Site, waiting: boolean): Promise<void> {
    const { saved, folder } = site;
    if (waiting) {
      const { ready } = await folder.keys();
      const keys = new Set(Object.values(saved.waits).flat());
      const need = saved.needs.find((wanted) => keys.has(wanted.key) && !ready.has(wanted.key));
      saved.state = "needs";
      saved.line = `Needs your ${need?.name ?? "key"} to go on`;
    } else {
      saved.state = "done";
      saved.line = Object.keys(saved.stuck).length === 0 ? (Object.keys(saved.open).length === 0 ? "Finished, and every piece was checked" : "Finished. What I could not confirm is in the remarks") : "Finished, with some pieces not solved. See the remarks";
      await writeFile(join(folder.root, "VENOM remarks.md"), remarksPaper(saved.blueprint.name, saved.blueprint.run, this.#remarks(saved)), "utf8");
    }
    await this.#mark(site);
    await this.#keep(site);
    this.#still();
    this.#show(saved, saved.state, saved.line);
  }

  #remarks(saved: Saved): BuildRemark[] {
    const names = new Map(this.#spots(saved).map((spot) => [spot.key, spot.piece.name]));
    return [...Object.entries(saved.stuck).map(([key, why]) => ({ what: `Not solved: ${names.get(key) ?? key}`, why })), ...Object.entries(saved.open).map(([key, why]) => ({ what: `Not confirmed: ${names.get(key) ?? key}`, why })), ...saved.blueprint.remains];
  }

  #spots(saved: Saved): Spot[] {
    return saved.blueprint.parts.flatMap((part, partIndex) => part.pieces.map((piece, index) => ({ key: pieceKey(partIndex, index), at: partIndex, part: part.name, piece }))).filter((spot) => !saved.dropped.includes(spot.key));
  }

  #wanted(saved: Saved): Set<string> {
    return new Set(saved.needs.map((need) => need.key));
  }

  #missing(saved: Saved, spot: Spot, ready: ReadonlySet<string>): string[] {
    const known = this.#wanted(saved);
    return [...new Set([...spot.piece.needs.filter((key) => known.has(key)), ...(saved.waits[spot.key] ?? [])])].filter((key) => !ready.has(key));
  }

  async #piece(site: Site, spot: Spot, signal: AbortSignal): Promise<Outcome> {
    const { saved } = site;
    const going = (saved.going[spot.key] ??= freshGoing(saved.broken[spot.key] ?? null));
    if (saved.broken[spot.key] !== undefined) {
      going.feedback = saved.broken[spot.key] ?? null;
      delete saved.broken[spot.key];
    }
    this.#doing = { job: site.saved.job, piece: workingOn(spot.piece.name, going.todo), began: Date.now(), steps: [], printed: "", hands: null, share: going.share };
    this.#options.stage.print(`\n${spot.part}: ${spot.piece.name}\n`);
    if (going.onScreen && going.round > workshopLimits.screenRounds && going.summary !== "") {
      saved.open[spot.key] = clip(going.feedback ?? "The checker could not confirm all of it.", buildLimits.result);
      saved.onScreen = true;
      delete saved.going[spot.key];
      return { kind: "passed", summary: clip(going.summary, 190) };
    }
    for (; going.round <= (going.onScreen ? workshopLimits.screenRounds : workshopLimits.rounds); going.round += 1) {
      if (going.phase === "build") {
        const built = await this.#builder(site, spot, going, signal);
        if (built.kind !== "built") {
          if (built.kind === "stuck") {
            delete saved.going[spot.key];
          }
          return built;
        }
        going.phase = "check";
        going.share = 1;
        this.#went(saved.job, 1);
        going.summary = built.summary;
        going.looked = null;
        await this.#note(site);
      }
      const verdict = await this.#checker(site, spot, signal, going);
      going.looked = null;
      const settled = !verdict.passed && verdict.unsure === true && going.onScreen;
      if (verdict.passed || settled) {
        delete saved.open[spot.key];
        if (settled) {
          saved.open[spot.key] = clip(verdict.found, buildLimits.result);
        }
        delete saved.going[spot.key];
        return { kind: "passed", summary: clip(going.summary, 190) };
      }
      going.phase = "build";
      going.feedback = clip([verdict.found, ...verdict.fixes.map((fix, index) => `${index + 1}. ${fix}`)].join("\n"), buildLimits.feedback);
    }
    delete saved.going[spot.key];
    return { kind: "stuck", why: clip(going.feedback ?? "The checker did not accept it.", buildLimits.result) };
  }

  async #builder(site: Site, spot: Spot, going: Going, signal: AbortSignal): Promise<Outcome | { readonly kind: "built"; readonly summary: string }> {
    let sight: readonly string[] = [];
    let handsFailed = 0;
    let goals = 0;
    for (let step = 1; step <= workshopLimits.builderSteps; step += 1) {
      if (this.#back && site.saved.onScreen) {
        going.history = [...remember(going.history), backStep];
      }
      this.#back = false;
      const { craft, refused } = await this.#think(site, spot, "builder", going.feedback, going.history, sight, signal);
      this.#show(site.saved, "building", craft.say);
      this.#remember(site.saved, spot, going, craft);
      going.step += 1;
      going.history = [...remember(going.history), { say: craft.say, results: clip(unsureStep(craft.actions), buildLimits.results) }];
      going.touching = touchedBy(craft.actions);
      going.onScreen ||= craft.actions.some((action) => action.kind === "hands" || action.kind === "listen" || (action.kind === "look" && action.at === "screen"));
      site.saved.onScreen ||= going.onScreen;
      await this.#note(site);
      const { results: happened, worked, asked, pictures } = await this.#carry(site, craft, refused, "builder", spot, signal);
      const byHand = craft.actions.some((action) => action.kind === "hands");
      handsFailed = byHand ? (worked ? 0 : handsFailed + 1) : handsFailed;
      goals += byHand ? 1 : 0;
      const results = byHand && !worked ? `${handsFailedWords(handsFailed)}\n${happened}`.slice(0, buildLimits.results) : happened;
      sight = pictures;
      going.history = [...going.history.slice(0, -1), { say: craft.say, results }];
      going.touching = [];
      await this.#mark(site);
      await this.#note(site);
      if (asked.length > 0) {
        return { kind: "needs", keys: asked };
      }
      if (craft.done !== null && worked && pictures.length === 0 && !craft.actions.some((action) => action.kind === "listen")) {
        return { kind: "built", summary: craft.done };
      }
      if (goals >= workshopLimits.screenGoals && worked) {
        return { kind: "built", summary: clip(`${craft.say} It is as far as ${goals} goals on the screen brought it.`, buildLimits.summary) };
      }
      if (handsFailed >= workshopLimits.handsInARow) {
        return { kind: "stuck", why: clip(`VENOM's hands could not do it ${handsFailed} times in a row. ${happened}`, buildLimits.result) };
      }
    }
    return { kind: "stuck", why: "It was not finished after many steps." };
  }

  #remember(saved: Saved, spot: Spot, going: Going, { todo, keep }: Craft): void {
    if (todo != null && todo.length > 0) {
      going.todo = todo;
      going.share = Math.max(going.share, shareOf(todo));
      this.#went(saved.job, going.share);
      if (this.#doing !== null) {
        this.#doing.piece = workingOn(spot.piece.name, todo);
      }
    }
    if (keep != null && keep.trim() !== "") {
      saved.keep = keep;
    }
  }

  async #checker(site: Site, spot: Spot, signal: AbortSignal, going: Going | null = null): Promise<CraftVerdict> {
    const history: CraftStep[] = [...(going?.looked?.history ?? [])];
    let proved = going?.looked?.proved ?? false;
    let sight: readonly string[] = [];
    for (let step = history.length + 1; step <= workshopLimits.checkerSteps; step += 1) {
      const { craft, refused } = await this.#think(site, spot, "checker", null, history, sight, signal);
      this.#show(site.saved, "building", `Checking: ${craft.say}`);
      const ready = craft.verdict !== null && (proved || (!craft.verdict.passed && craft.actions.length === 0));
      if (craft.verdict !== null && ready && craft.actions.length === 0) {
        return craft.verdict;
      }
      const carried = await this.#carry(site, craft, refused, "checker", spot, signal);
      if (craft.verdict !== null && ready && carried.worked && carried.pictures.length === 0 && !craft.actions.some((action) => action.kind === "listen")) {
        return craft.verdict;
      }
      proved ||= carried.proved;
      sight = carried.pictures;
      const early = craft.verdict === null ? "" : "\nYour verdict was not taken: run the proof yourself first, then answer with the verdict and no actions.";
      history.push({ say: craft.say, results: clip(carried.results + early, buildLimits.results) });
      if (going !== null) {
        going.looked = { history: [...history], proved };
        await this.#mark(site);
        await this.#note(site);
      }
    }
    return { passed: false, found: "The checker could not reach a verdict.", fixes: ["Make the proof of this piece quick and clear to run, then prove it again."] };
  }

  async #think(site: Site, spot: Spot, role: CraftRequest["role"], feedback: string | null, history: readonly CraftStep[], sight: readonly string[], signal: AbortSignal): Promise<{ readonly craft: Craft; readonly refused: readonly RefusedAction[] }> {
    const { saved, folder } = site;
    await this.#hold(saved.job, signal);
    if (this.#doing !== null) {
      this.#doing.steps = [...this.#doing.steps.slice(-shownSteps), { act: "think", words: role === "checker" ? "Checking the work" : "Thinking about the next step", state: "now" }];
      this.#beat(saved.job);
    }
    const started = this.#now();
    if (saved.worked.day !== dayOf(started)) {
      saved.worked = { day: dayOf(started), ms: 0 };
    }
    if (saved.worked.ms >= workshopLimits.dayMs) {
      throw new Pause("resting", restWords);
    }
    const { ready, secrets } = await folder.keys(this.#wanted(saved));
    const names = new Map(this.#spots(saved).map((known) => [known.key, `${numberOf(known.key)} ${known.part} / ${known.piece.name}`]));
    const asked: Omit<CraftRequest, "request_id"> = {
      role,
      job: jobWords(saved.words, saved.added),
      stack: saved.blueprint.stack,
      run: saved.blueprint.run,
      facts: factsToTell(saved.proved),
      part: spot.part,
      piece: spot.piece,
      finished: Object.entries(saved.finished).map(([key, summary]) => clip(`${names.get(key) ?? key}: ${summary}`, buildLimits.doneLine)).slice(-buildLimits.done),
      tree: clip(`${folder.root}\n${await folder.tree(buildLimits.tree - folder.root.length - 2)}`, buildLimits.tree),
      keys: saved.needs.map((need) => ({ key: need.key, name: need.name, ready: ready.has(need.key) })),
      feedback,
      notes: herNotes(saved),
      todo: role === "builder" ? (saved.going[spot.key]?.todo ?? []) : [],
      keep: saved.keep,
      history: remember(history),
      computer: computerTold(site.computer, saved.chosen),
      pictures: [...sight],
    };
    const crafted = await this.#patiently(signal, (tries) => this.#options.craft(withoutSecrets(tries === 0 ? asked : { ...asked, history: remember([...history, smaller]) }, secrets), signal));
    saved.worked.ms += Math.max(0, this.#now().getTime() - started.getTime());
    return crafted;
  }

  async #carry(site: Site, craft: Craft, refused: readonly RefusedAction[], role: CraftRequest["role"], spot: Spot, signal: AbortSignal): Promise<Carried> {
    const told: string[] = [];
    const pictures: string[] = [];
    const speaking = craft.actions.filter((action) => action.kind === "read" || action.kind === "run" || action.kind === "look" || action.kind === "hands" || action.kind === "listen").length;
    const echoed = role === "builder" ? echoOf(craft.actions, resultsRoom * (speaking === 0 ? 1 : 0.6)) : new Set<CraftAction>();
    const room = Math.floor((resultsRoom - [...echoed].reduce((sum, action) => sum + (action.kind === "write" ? action.content.length : 0), 0)) / Math.max(1, speaking));
    let proved = false;
    const before = (this.#doing?.steps ?? []).filter((step) => step.state === "done" || step.state === "failed").slice(-1);
    if (this.#doing !== null) {
      this.#doing.steps = [...before, ...craft.actions.map((action): LiveStep => ({ act: actOf(action), words: actionWords(action), state: "next" }))];
      this.#doing.printed = "";
    }
    for (const [index, action] of craft.actions.entries()) {
      if (signal.aborted) {
        throw new Pause("stopped", stoppedWords);
      }
      await this.#hold(site.saved.job, signal);
      const because = refused.find((no) => no.action === index)?.because;
      const started = this.#now().getTime();
      this.#waited = 0;
      this.#tick(before.length + index, "now");
      const done: Acted = because === undefined ? await this.#act(site, action, role, room, spot, pictures.length, signal) : { words: because, worked: false, asked: null };
      site.saved.worked.ms += Math.max(0, this.#now().getTime() - started - this.#waited);
      this.#tick(before.length + index, done.worked ? "done" : "failed");
      told.push(`${index + 1}. ${done.words}${action.kind === "write" && done.worked && echoed.has(action) ? ` It holds exactly this now:\n${action.content}` : ""}`);
      pictures.push(...(done.pictures ?? []));
      if (done.asked !== null) {
        return { results: told.join("\n"), worked: false, proved, asked: [done.asked], pictures };
      }
      proved ||= because === undefined && ((action.kind === "run" && !done.words.startsWith(askFirst)) || ((action.kind === "look" || action.kind === "listen") && done.worked));
      if (!done.worked) {
        const left = craft.actions.length - index - 1;
        return { results: clip([...told, ...(left === 0 ? [] : [`The ${left} actions after it were not carried out.`])].join("\n"), buildLimits.results), worked: false, proved, asked: [], pictures };
      }
    }
    return { results: clip(told.length === 0 ? "No actions." : told.join("\n"), buildLimits.results), worked: true, proved, asked: [], pictures };
  }

  async #command(command: string, seconds: number, room: number, { saved, folder }: Site, signal: AbortSignal): Promise<Acted> {
    const { secrets } = await folder.keys(this.#wanted(saved));
    const heard = this.#hear(secrets);
    this.#options.stage.print(withoutSecrets(`\nPS> ${command}\n`, secrets));
    const result = await this.#options.run(command, signal, { folder: folder.root, seconds, newest: Math.max(400, room - 200), heard: heard.take }).finally(heard.end);
    if (result.kind === "stopped") {
      throw new Pause("stopped", stoppedWords);
    }
    if (result.kind === "unrun") {
      return { words: result.detail, worked: false, asked: null };
    }
    const { ran } = result;
    const ended = ran.code === null ? `It did not finish in ${seconds} s and was stopped.` : `It ended with exit code ${ran.code}.`;
    return { words: withoutSecrets(`${ended}${ran.cut ? " Only the end of its output is shown." : ""}\n${ran.output === "" ? "It printed nothing." : ran.output}`, secrets), worked: ran.code === 0, asked: null };
  }

  async #write({ saved, folder, computer }: Site, path: string, content: string, signal: AbortSignal): Promise<string> {
    const { stage, growMs = 110 } = this.#options;
    const editor = saved.chosen.front ? this.#editor(saved, computer) : null;
    const target = await folder.place(path);
    if (!stage.edits(editor)) {
      return folder.write(path, content);
    }
    const lines = content.split("\n");
    const steps = Math.min(growSteps, Math.floor(lines.length / 4));
    for (let step = 1; step < steps && !signal.aborted; step += 1) {
      const upto = Math.ceil((lines.length * step) / steps);
      await folder.write(path, `${lines.slice(0, upto).join("\n")}\n`);
      if (step === 1) {
        stage.file(target, 1, folder.root, editor);
      }
      await rest(growMs, undefined, { signal }).catch(() => undefined);
    }
    const words = await folder.write(path, content);
    if (steps <= 1) {
      stage.file(target, 1, folder.root, editor);
    }
    return words;
  }

  async #edit({ saved, folder, computer }: Site, action: Extract<CraftAction, { kind: "edit" }>): Promise<string> {
    const words = await folder.edit(action.path, action.find, action.replace);
    const editor = saved.chosen.front ? this.#editor(saved, computer) : null;
    if (this.#options.stage.edits(editor)) {
      const target = await folder.place(action.path);
      const text = (await readFile(target, "utf8")).replace(/\r\n?/gu, "\n");
      const at = Math.max(0, text.indexOf(action.replace.replace(/\r\n?/gu, "\n")));
      this.#options.stage.file(target, text.slice(0, at).split("\n").length, folder.root, editor);
    }
    return words;
  }

  async #act(site: Site, action: CraftAction, role: CraftRequest["role"], room: number, spot: Spot, shown: number, signal: AbortSignal): Promise<Acted> {
    const { saved, folder } = site;
    try {
      switch (action.kind) {
        case "write":
        case "edit":
          if (role === "checker") {
            return { words: "The checker never changes files.", worked: false, asked: null };
          }
          return { words: action.kind === "write" ? await this.#write(site, action.path, action.content, signal) : await this.#edit(site, action), worked: true, asked: null };
        case "read":
          return { words: await folder.read(action.path, action.line, room), worked: true, asked: null };
        case "run": {
          return installsOnComputer(action.command) ? { words: `${askFirst} Use get when she said yes to it before the work began, or work with what she has.`, worked: false, asked: null } : await this.#command(action.command, action.seconds, room, site, signal);
        }
        case "get": {
          if (role === "checker") {
            return { words: "The checker never installs anything.", worked: false, asked: null };
          }
          if (!saved.chosen.allowed.some((name) => sameName(name, action.name))) {
            return { words: `She did not say yes to ${action.name} before the work began, and nobody answers questions now. Work without it, with what she has, and name it in done when something is missing because of it.`, worked: false, asked: null };
          }
          return await this.#command(action.command, action.seconds, room, site, signal);
        }
        case "show": {
          if (!saved.chosen.front || role === "checker") {
            return { words: "Not opened, because she is not watching now. Go on.", worked: true, asked: null };
          }
          const at = action.at.trim();
          const page = /^[a-z]+:\/\//iu.test(at);
          if (page) {
            await sightOf(at, folder);
          }
          return { words: await this.#options.stage.show(page ? at : await folder.place(at), action.program, site.computer), worked: true, asked: null };
        }
        case "look": {
          const seen = await this.#options.look(await sightOf(action.at, folder), signal);
          const pictures = seen.pictures.slice(0, buildLimits.pictures - shown);
          return { words: clip(namedPictures(action.at, seen.words, shown + 1, pictures.length), Math.max(400, room)), worked: pictures.length > 0, asked: null, pictures };
        }
        case "listen": {
          const heard = await this.#options.listen?.({ goal: action.goal, seconds: action.seconds }, signal);
          if (signal.aborted) {
            throw new Pause("stopped", stoppedWords);
          }
          return { words: clip(heard?.words ?? deafWords, Math.max(400, room)), worked: true, asked: null };
        }
        case "hands": {
          if (role === "checker") {
            return { words: "The checker looks and measures, and never works on the screen.", worked: false, asked: null };
          }
          const done = await this.#options.hands(
            {
              goal: action.goal,
              title: `${saved.blueprint.name}: ${spot.piece.name}`,
              brief: screenBrief(saved),
              began: (task) => this.#handed(saved.job, task),
              went: (part) => {
                const going = saved.going[spot.key];
                const share = shareOf(going?.todo ?? [], part);
                if (going !== undefined) {
                  going.share = Math.max(going.share, share);
                }
                this.#went(saved.job, share);
              },
              heard: (words) => {
                saved.heard = hearing(saved.heard, words);
                void this.#note(site).catch((error: unknown) => console.warn("[venom] could not keep what she said", error));
              },
            },
            signal,
          ).finally(() => this.#handed(saved.job, null));
          if (signal.aborted) {
            throw new Pause("stopped", stoppedWords);
          }
          const seen = await this.#options.look({ kind: "screen" }, signal).catch(() => ({ words: "", pictures: [] }));
          const pictures = seen.pictures.slice(0, buildLimits.pictures - shown);
          return { words: clip(`${done.words} ${namedPictures("the screen", "", shown + 1, pictures.length)}`, Math.max(400, room)), worked: done.worked, asked: null, pictures };
        }
        case "need": {
          if (role === "checker") {
            return { words: "The checker never asks for keys.", worked: false, asked: null };
          }
          if ((await folder.keys()).ready.has(action.need.key)) {
            return { words: `${action.need.key} is already filled in.`, worked: true, asked: null };
          }
          if (!saved.needs.some((need) => need.key === action.need.key)) {
            if (saved.needs.length >= buildLimits.needs * 2) {
              return { words: "Too many keys are asked for already. Work without this one.", worked: false, asked: null };
            }
            saved.needs.push(action.need);
          }
          return { words: `Asked her for ${action.need.name}.`, worked: true, asked: action.need.key };
        }
      }
    } catch (error) {
      if (error instanceof Pause) {
        throw error;
      }
      return { words: error instanceof FolderRefusal ? error.message : `It did not work: ${error instanceof Error ? clip(error.message, 300) : "unknown reason"}`, worked: false, asked: null };
    }
  }

  async #patiently<T extends { readonly type: string }>(signal: AbortSignal, ask: (tries: number) => Promise<T>): Promise<Exclude<T, { readonly type: "failed" }>> {
    const waits = this.#options.waitsMs ?? defaultWaits;
    for (let tries = 0; ; tries += 1) {
      const answer = signal.aborted ? null : await ask(tries).catch(() => null);
      if (signal.aborted) {
        throw new Pause("stopped", stoppedWords);
      }
      if (answer !== null && answer.type !== "failed") {
        return answer as Exclude<T, { readonly type: "failed" }>;
      }
      const wait = waits[tries];
      const ill = (await this.#options.doctor?.().catch(() => null)) ?? null;
      if (signal.aborted) {
        throw new Pause("stopped", stoppedWords);
      }
      if (ill !== null && ill !== "failed" && (wait === undefined || firmBlockers.has(ill.kind))) {
        if (this.#busy !== null) {
          this.#options.blocked?.(this.#busy.job, ill);
        }
        throw new Pause("stopped", blockedWords[ill.kind]);
      }
      if (wait === undefined) {
        throw new Pause("stopped", lostWords);
      }
      await rest(wait, undefined, { signal }).catch(() => undefined);
    }
  }

  #now(): Date {
    return this.#options.now?.() ?? new Date();
  }
}
