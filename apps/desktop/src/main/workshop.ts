import { randomUUID } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as rest } from "node:timers/promises";
import { Blueprint, buildLimits, BuildFact, BuildNeed, BuildPart, BuildRemark, type BlueprintReply, type BlueprintRequest, type BuildPiece, type Craft, type CraftAction, type CraftReply, type CraftRequest, type CraftStep, type CraftVerdict, type RefusedAction } from "@venom/contracts";
import { z } from "zod";
import type { Job } from "../shared/bridge.ts";
import { isBuilding, type BuildAnswer, type BuildPaper, type BuildState, type BuildView, type KeyStep } from "../shared/build-view.ts";
import type { CommandRan, RunOptions } from "./commands.ts";
import { writeJson } from "./jobs-store.ts";
import { FolderRefusal, withoutSecrets, WorkshopFolder } from "./workshop-folder.ts";
import { factsToTell, grow, jobWords, proposalsOf, underway } from "./workshop-growth.ts";
import type { UseHands } from "./workshop-hands.ts";
import { pieceKey, planPaper, proveFacts, remarksPaper, shelve, type FullSource } from "./workshop-papers.ts";
import { namedPictures, sightOf, type Look } from "./workshop-sight.ts";

export interface GatheredSources {
  readonly texts: readonly FullSource[];
  readonly unread: readonly string[];
}

export interface WorkshopOptions {
  readonly kept: string;
  readonly projects: string;
  readonly plan: (asked: Omit<BlueprintRequest, "request_id">, signal: AbortSignal) => Promise<BlueprintReply>;
  readonly craft: (asked: Omit<CraftRequest, "request_id">, signal: AbortSignal) => Promise<CraftReply>;
  readonly run: (command: string, signal: AbortSignal, options: RunOptions) => Promise<CommandRan>;
  readonly gather: (job: Job) => Promise<GatheredSources>;
  readonly errand: (job: Job) => Promise<BuildAnswer>;
  readonly look: Look;
  readonly hands: UseHands;
  readonly openPage: (address: string) => void;
  readonly openText: (path: string) => void;
  readonly openFolder: (path: string) => void;
  readonly changed: (view: BuildView) => void;
  readonly working: (on: boolean) => void;
  readonly now?: () => Date;
  readonly waitsMs?: readonly number[];
}

export const workshopLimits = { builderSteps: 40, checkerSteps: 14, rounds: 4, stuckInARow: 2, dayMs: 5 * 60 * 60 * 1000, recent: 6, older: 700 } as const;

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
  state: z.enum(["resting", "stopped", "needs", "done"]),
  line: z.string(),
  trouble: z.string().nullable(),
  worked: z.object({ day: z.string(), ms: z.number() }),
  adds: z.array(z.string()).default([]),
  added: z.array(z.string()).default([]),
  dropped: z.array(z.string()).default([]),
  proposals: z.array(z.object({ what: z.string(), why: z.string(), answer: z.enum(["open", "yes", "no"]) })).default([]),
});

type Saved = z.infer<typeof Saved>;
type Outcome = { readonly kind: "passed"; readonly summary: string } | { readonly kind: "needs"; readonly keys: readonly string[] } | { readonly kind: "stuck"; readonly why: string };

interface Site {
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
const restWords = "VENOM worked five hours today. Start it again to go on.";
const lostWords = "VENOM's thinking did not answer several times in a row. Everything finished is kept. Start it again in a moment.";
const stuckWords = "Two pieces in a row could not be solved, so VENOM stopped before wasting more. Everything finished is kept.";

function folderName(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/gu, " ").trim().slice(0, 60).trim();
  return clean === "" ? "Project" : clean;
}

function notesOf(job: Job): string {
  const known = job.understanding;
  const read = known === null ? [] : [`Goal: ${known.goal}`, `She gets: ${known.deliverable}`, ...known.steps.map((step, index) => `Step ${index + 1}: ${step}`), ...known.files.map((file) => `${file.name}: ${file.about} ${file.points.join("; ")}`)];
  return clip([...job.notes.map((note) => `Her note: ${note}`), ...read].join("\n"), buildLimits.notes);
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
    await this.#loaded;
    if (this.#busy !== null) {
      return this.#busy.job === job.id ? { ok: true } : { ok: false, reason: `VENOM is working on ${this.#views.get(this.#busy.job)?.name ?? "another job"}. Stop it or let it finish first.` };
    }
    const abort = new AbortController();
    this.#busy = { job: job.id, abort };
    this.#options.working(true);
    void this.#work(job, abort.signal)
      .catch((error: unknown) => {
        console.error("[venom] the workshop stopped unexpectedly", error);
        this.#fall(job, "Something unexpected stopped the work. Everything finished is kept. Start it again.");
      })
      .finally(() => {
        const late = !abort.signal.aborted && this.#live?.saved.state === "done" && this.#live.saved.adds.length > 0;
        this.#busy = null;
        this.#live = null;
        this.#early = [];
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
      this.#show(saved, busy ? "building" : saved.state, busy ? "Heard. VENOM adds it after the piece it is working on" : "Kept. VENOM adds it when this job goes on");
      return { ok: true };
    }
    await this.#keep(site);
    return this.start(job);
  }

  async answer(job: Job, what: string, yes: boolean): Promise<BuildAnswer> {
    await this.#loaded;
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
    await rm(this.#file(job), { force: true }).catch(() => undefined);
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
    return saved === null ? null : { saved, folder: new WorkshopFolder(saved.folder) };
  }

  #keep(site: Site): Promise<void> {
    this.#saving = this.#saving.catch(() => undefined).then(() => this.#store(site));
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
    const { ready } = await new WorkshopFolder(saved.folder).keys();
    const asked = new Set(Object.values(saved.waits).flat());
    return {
      job: saved.job,
      name: saved.blueprint.name,
      state,
      percent: total === 0 ? 0 : Math.floor((done / total) * 100),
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
      this.#views.set(saved.job, view);
      this.#options.changed(view);
    });
  }

  #tell(job: Job, state: BuildState, line: string, trouble: string | null = null): void {
    const view: BuildView = { job: job.id, name: job.title, state, percent: 0, line, folder: "", facts: 0, unproved: 0, parts: [], need: null, remarks: [], trouble, ideas: [] };
    this.#views.set(job.id, view);
    this.#options.changed(view);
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

  async #work(job: Job, signal: AbortSignal): Promise<void> {
    const site = (await this.#site(job.id)) ?? (await this.#begin(job, signal));
    if (site === null) {
      return;
    }
    const { saved } = site;
    this.#live = site;
    saved.adds.push(...this.#early.splice(0));
    saved.trouble = null;
    saved.stuck = {};
    try {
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
      await this.#keep(site);
      this.#show(saved, saved.state, saved.line);
    }
  }

  async #begin(job: Job, signal: AbortSignal): Promise<Site | null> {
    this.#tell(job, "planning", "Reading everything you gave, in full");
    const gathered = await this.#options.gather(job);
    if (signal.aborted) {
      this.#tell(job, "stopped", "Stopped before the plan was ready");
      return null;
    }
    const shelf = shelve(gathered.texts);
    this.#tell(job, "planning", "Planning the whole job, part by part");
    const planned = await this.#patiently(signal, () => this.#options.plan({ job: job.description.slice(0, buildLimits.job), notes: notesOf(job), sources: shelf.sources, adding: null }, signal)).catch((error: unknown) => {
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
      const sent = await this.#options.errand(job);
      this.#tell(job, sent.ok ? "done" : "stopped", sent.ok ? "This one is done on your screen, not in the workshop" : sent.reason, sent.ok ? null : sent.reason);
      return null;
    }
    const { proved, unproved } = proveFacts(blueprint.facts, job.description, gathered.texts);
    const root = join(this.#options.projects, `${folderName(blueprint.name)} ${randomUUID().slice(0, 4)}`);
    const folder = new WorkshopFolder(root);
    await folder.prepare();
    for (const [index, source] of gathered.texts.entries()) {
      await folder.write(`docs/sources/${String(index + 1).padStart(2, "0")} ${folderName(source.name)}.txt`, source.text);
    }
    const site: Site = {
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
        proposals: proposalsOf(blueprint),
      },
    };
    await this.#keep(site);
    return site;
  }

  async #build(site: Site, signal: AbortSignal): Promise<void> {
    const { saved, folder } = site;
    let stuckInARow = 0;
    for (;;) {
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

  async #grow(site: Site, signal: AbortSignal): Promise<void> {
    const { saved } = site;
    for (let words = saved.adds[0]; words !== undefined; words = saved.adds[0]) {
      const adding = words;
      this.#show(saved, "building", "Putting what you added into the plan");
      const { blueprint } = await this.#patiently(signal, () => this.#options.plan({ job: jobWords(saved.words, saved.added), notes: "", sources: [], adding: { words: adding, plan: underway(saved) } }, signal));
      const parts = grow(saved, blueprint, adding, saved.words);
      saved.adds.shift();
      saved.added.push(adding);
      await this.#keep(site);
      this.#show(saved, "building", parts.length === 0 ? "Heard. The coming work follows it" : `Added to the plan: ${parts.map((part) => part.name).join(", ")}`);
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
      saved.line = Object.keys(saved.stuck).length === 0 ? "Finished, and every piece was checked" : "Finished, with some pieces not solved. See the remarks";
      await writeFile(join(folder.root, "VENOM remarks.md"), remarksPaper(saved.blueprint.name, saved.blueprint.run, this.#remarks(saved)), "utf8");
    }
    await this.#keep(site);
    this.#show(saved, saved.state, saved.line);
  }

  #remarks(saved: Saved): BuildRemark[] {
    const names = new Map(this.#spots(saved).map((spot) => [spot.key, spot.piece.name]));
    return [...Object.entries(saved.stuck).map(([key, why]) => ({ what: `Not solved: ${names.get(key) ?? key}`, why })), ...saved.blueprint.remains];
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
    let feedback: string | null = null;
    let history: CraftStep[] = [];
    for (let round = 1; round <= workshopLimits.rounds; round += 1) {
      const built = await this.#builder(site, spot, feedback, history, signal);
      if (built.kind !== "built") {
        return built;
      }
      history = built.history;
      const verdict = await this.#checker(site, spot, signal);
      if (verdict.passed) {
        return { kind: "passed", summary: clip(built.summary, 190) };
      }
      feedback = clip([verdict.found, ...verdict.fixes.map((fix, index) => `${index + 1}. ${fix}`)].join("\n"), buildLimits.feedback);
    }
    return { kind: "stuck", why: clip(feedback ?? "The checker did not accept it.", buildLimits.result) };
  }

  async #builder(site: Site, spot: Spot, feedback: string | null, before: readonly CraftStep[], signal: AbortSignal): Promise<Outcome | { readonly kind: "built"; readonly summary: string; readonly history: CraftStep[] }> {
    const history = [...before];
    let sight: readonly string[] = [];
    for (let step = 1; step <= workshopLimits.builderSteps; step += 1) {
      const { craft, refused } = await this.#think(site, spot, "builder", feedback, history, sight, signal);
      this.#show(site.saved, "building", craft.say);
      const { results, worked, asked, pictures } = await this.#carry(site, craft, refused, "builder", spot, signal);
      sight = pictures;
      if (asked.length > 0) {
        return { kind: "needs", keys: asked };
      }
      history.push({ say: craft.say, results });
      if (craft.done !== null && worked && pictures.length === 0) {
        return { kind: "built", summary: craft.done, history };
      }
    }
    return { kind: "stuck", why: "It was not finished after many steps." };
  }

  async #checker(site: Site, spot: Spot, signal: AbortSignal): Promise<CraftVerdict> {
    const history: CraftStep[] = [];
    let proved = false;
    let sight: readonly string[] = [];
    for (let step = 1; step <= workshopLimits.checkerSteps; step += 1) {
      const { craft, refused } = await this.#think(site, spot, "checker", null, history, sight, signal);
      this.#show(site.saved, "building", `Checking: ${craft.say}`);
      if (craft.verdict !== null && (proved || !craft.verdict.passed) && craft.actions.length === 0) {
        return craft.verdict;
      }
      const carried = await this.#carry(site, craft, refused, "checker", spot, signal);
      proved ||= carried.proved;
      sight = carried.pictures;
      const early = craft.verdict === null ? "" : "\nYour verdict was not taken: run the proof yourself first, then answer with the verdict and no actions.";
      history.push({ say: craft.say, results: clip(carried.results + early, buildLimits.results) });
    }
    return { passed: false, found: "The checker could not reach a verdict.", fixes: ["Make the proof of this piece quick and clear to run, then prove it again."] };
  }

  async #think(site: Site, spot: Spot, role: CraftRequest["role"], feedback: string | null, history: readonly CraftStep[], sight: readonly string[], signal: AbortSignal): Promise<{ readonly craft: Craft; readonly refused: readonly RefusedAction[] }> {
    const { saved, folder } = site;
    const started = this.#now();
    if (saved.worked.day !== dayOf(started)) {
      saved.worked = { day: dayOf(started), ms: 0 };
    }
    if (saved.worked.ms >= workshopLimits.dayMs) {
      throw new Pause("resting", restWords);
    }
    const { ready, secrets } = await folder.keys(this.#wanted(saved));
    const names = new Map(this.#spots(saved).map((known) => [known.key, `${known.part} / ${known.piece.name}`]));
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
      history: remember(history),
      pictures: [...sight],
    };
    const crafted = await this.#patiently(signal, (tries) => this.#options.craft(withoutSecrets(tries === 0 ? asked : { ...asked, history: remember([...history, smaller]) }, secrets), signal));
    saved.worked.ms += Math.max(0, this.#now().getTime() - started.getTime());
    return crafted;
  }

  async #carry(site: Site, craft: Craft, refused: readonly RefusedAction[], role: CraftRequest["role"], spot: Spot, signal: AbortSignal): Promise<Carried> {
    const told: string[] = [];
    const pictures: string[] = [];
    const speaking = craft.actions.filter((action) => action.kind === "read" || action.kind === "run" || action.kind === "look" || action.kind === "hands").length;
    const room = Math.floor((buildLimits.results - 1200) / Math.max(1, speaking));
    let proved = false;
    for (const [index, action] of craft.actions.entries()) {
      if (signal.aborted) {
        throw new Pause("stopped", "Stopped. Everything finished is kept");
      }
      const because = refused.find((no) => no.action === index)?.because;
      const started = this.#now().getTime();
      const done: Acted = because === undefined ? await this.#act(site, action, role, room, spot, pictures.length, signal) : { words: because, worked: false, asked: null };
      site.saved.worked.ms += Math.max(0, this.#now().getTime() - started);
      told.push(`${index + 1}. ${done.words}`);
      pictures.push(...(done.pictures ?? []));
      if (done.asked !== null) {
        return { results: told.join("\n"), worked: false, proved, asked: [done.asked], pictures };
      }
      proved ||= because === undefined && (action.kind === "run" || (action.kind === "look" && done.worked));
      if (!done.worked) {
        const left = craft.actions.length - index - 1;
        return { results: clip([...told, ...(left === 0 ? [] : [`The ${left} actions after it were not carried out.`])].join("\n"), buildLimits.results), worked: false, proved, asked: [], pictures };
      }
    }
    return { results: clip(told.length === 0 ? "No actions." : told.join("\n"), buildLimits.results), worked: true, proved, asked: [], pictures };
  }

  async #act({ saved, folder }: Site, action: CraftAction, role: CraftRequest["role"], room: number, spot: Spot, shown: number, signal: AbortSignal): Promise<Acted> {
    try {
      switch (action.kind) {
        case "write":
        case "edit":
          if (role === "checker") {
            return { words: "The checker never changes files.", worked: false, asked: null };
          }
          return { words: action.kind === "write" ? await folder.write(action.path, action.content) : await folder.edit(action.path, action.find, action.replace), worked: true, asked: null };
        case "read":
          return { words: await folder.read(action.path, action.line, room), worked: true, asked: null };
        case "run": {
          const { secrets } = await folder.keys(this.#wanted(saved));
          const result = await this.#options.run(action.command, signal, { folder: folder.root, seconds: action.seconds, newest: Math.max(400, room - 200) });
          if (result.kind === "stopped") {
            throw new Pause("stopped", "Stopped. Everything finished is kept");
          }
          if (result.kind === "unrun") {
            return { words: result.detail, worked: false, asked: null };
          }
          const { ran } = result;
          const ended = ran.code === null ? `It did not finish in ${action.seconds} s and was stopped.` : `It ended with exit code ${ran.code}.`;
          return { words: withoutSecrets(`${ended}${ran.cut ? " Only the end of its output is shown." : ""}\n${ran.output === "" ? "It printed nothing." : ran.output}`, secrets), worked: ran.code === 0, asked: null };
        }
        case "look": {
          const seen = await this.#options.look(await sightOf(action.at, folder), signal);
          const pictures = seen.pictures.slice(0, buildLimits.pictures - shown);
          return { words: clip(namedPictures(action.at, seen.words, shown + 1, pictures.length), Math.max(400, room)), worked: pictures.length > 0, asked: null, pictures };
        }
        case "hands": {
          if (role === "checker") {
            return { words: "The checker looks and measures, and never works on the screen.", worked: false, asked: null };
          }
          const done = await this.#options.hands(action.goal, `${saved.blueprint.name}: ${spot.piece.name}`, signal);
          if (signal.aborted) {
            throw new Pause("stopped", "Stopped. Everything finished is kept");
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
        throw new Pause("stopped", "Stopped. Everything finished is kept");
      }
      if (answer !== null && answer.type !== "failed") {
        return answer as Exclude<T, { readonly type: "failed" }>;
      }
      const wait = waits[tries];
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
