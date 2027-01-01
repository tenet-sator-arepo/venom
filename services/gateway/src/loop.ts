import {
  engines,
  MoveRequest,
  nothingChanged,
  pictureChanged,
  guardLimits,
  jobLimits,
  pauseLimits,
  screenLimits,
  unsealedWords,
  sureScreenMove,
  workingLimits,
  type AdvisorBrief,
  type Blocker,
  type BlockerKind,
  type Lesson,
  type SavedPlace,
  type Approach,
  type CommandBody,
  type CommandOutcome,
  type CommandReport,
  type Device,
  type EarlierGoal,
  type EngineId,
  type EngineLevel,
  type EngineSpec,
  type FollowHowTo,
  type MakeMove,
  type MemoryContext,
  type MoveOutcome,
  type MoveReply,
  type NextMove,
  type ChecklistStep,
  type GoalQuestion,
  type JobBrief,
  type Observation,
  type ObservationReport,
  type PauseStage,
  type PastMove,
  type PowerStatus,
  type RecentJob,
  type ScreenMove,
  type ScreenOpen,
  type SureMove,
  type ScreenPoint,
  type ScreenSpot,
  type SkillDraft,
  type SpotReport,
  type StuckEngine,
  type StuckReason,
  type Task,
  type TaskMove,
  type Thumbnail,
  type TokenUsage,
  type WorkingJob,
} from "@venom/contracts";
import type { DeviceRef, ReplayStep } from "@venom/db";
import type { Identity } from "@venom/identity";
import { addUsage, nothingUsed, type Memory } from "@venom/memory";
import { PowerError, type Availability, type Power } from "@venom/power";
import { handsOff, judgeMove, type CommandSigner } from "@venom/safety";
import type { Carried, Goals, Resumable, Tasks } from "@venom/tasks";
import type { FastifyBaseLogger } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { BrainError, type Brain } from "./brain.ts";
import type { LiveHub } from "./live-hub.ts";
import { carriedOver, focusOnly, knownMove, placeOf, sameScreen, targetOf } from "./replay.ts";
import type { SaidKind } from "./runner.ts";
import { thumbnailOf } from "./thumbnail.ts";
import {
  answeredWords,
  askingAdvisorWords,
  carryOnWords,
  circleWords,
  sameBoxWords,
  fetchedAgainWords,
  endBriefs,
  fetchedBrief,
  fetchedDoneAnswer,
  fetchedWords,
  doneAnswer,
  goalCannotWords,
  goalDoneWords,
  goalFailedWords,
  manyClicksWords,
  betweenWords,
  deadSpotWords,
  draggedWords,
  retypedWords,
  toggledWords,
  greyedWords,
  movesFailedWords,
  goalPowerWords,
  guidedWords,
  lostDeviceWords,
  busyThinkingWords,
  lostThinkingWords,
  slowThinkingWords,
  backDeviceWords,
  backToWords,
  backThinkingWords,
  goneDeviceWords,
  goneThinkingWords,
  keepGoingWords,
  lockedWords,
  moveQuestionWords,
  stillAskingWords,
  offerWords,
  openedWords,
  pairedWords,
  refusedMoveWords,
  rereadWords,
  replaySeenWords,
  startIntent,
  placeWords,
  startSeenWords,
  sureSeenWords,
  ownRuleWords,
  unguardedWords,
  stepByStepWords,
  stillWords,
  stillLockedWords,
  stopHereWords,
  timeUpWords,
  unsealedGoalWords,
  unlockedWords,
  goOnChoice,
  goOnNowChoice,
  heldWords,
  leaveChoice,
  soonWords,
  waitChoice,
  youFirstWords,
  youDoneWords,
} from "./words.ts";

export interface LoopLimits {
  readonly moves: number;
  readonly totalMs: number;
  readonly jobMoves: number;
  readonly jobMs: number;
  readonly failuresInARow: number;
  readonly spotClicks: number;
  readonly retryMs: number;
  readonly graceMs: number;
  readonly recheckMs: number;
  readonly quietMs: number;
  readonly countdownMs: number;
}

export interface LoopOptions {
  readonly goals: Goals;
  readonly tasks: Tasks;
  readonly brain: Brain;
  readonly power: Power;
  readonly memory: Memory;
  readonly identity: Pick<Identity, "devices">;
  readonly signer: CommandSigner;
  readonly hub: LiveHub;
  readonly log: FastifyBaseLogger;
  readonly closing: AbortSignal;
  readonly limits?: Partial<LoopLimits>;
  track(work: Promise<unknown>): void;
  availableEngines(): Promise<Availability>;
  publishTask(accountId: string, requestId: string, task: Task): void;
  publishMove(accountId: string, requestId: string, move: TaskMove, picture: Thumbnail | null): void;
  publishPower(accountId: string, requestId: string, status: PowerStatus): void;
  publishBlocker(accountId: string, requestId: string, blocker: Blocker | null): void;
  followed(accountId: string, taskId: string): Promise<FollowHowTo | null>;
  replay(accountId: string, taskId: string): Promise<readonly ReplayStep[]>;
  advisors(accountId: string): Promise<readonly AdvisorBrief[]>;
  advisorAsked(accountId: string, name: string): Promise<boolean>;
  advisorsHelped(accountId: string, names: readonly string[]): Promise<void>;
  rules(accountId: string): Promise<readonly string[]>;
  skills(accountId: string, text: string, requestId: string): Promise<{ readonly skills: readonly SkillDraft[]; readonly usage: TokenUsage }>;
  tell(task: Task, kind: SaidKind, text: string, moveId: string | null): Promise<void>;
  finished(task: Task): Promise<void>;
}

export type Word = "yes" | "no" | null;

type Answer =
  | { readonly kind: "report"; readonly outcome: CommandOutcome; readonly detail: string; readonly observation: Observation | null }
  | { readonly kind: "observation"; readonly observation: Observation }
  | { readonly kind: "spot"; readonly spot: ScreenSpot | null }
  | { readonly kind: "lost"; readonly detail: string };

interface Awaiting {
  readonly deviceId: string;
  settle(answer: Answer): void;
}

interface Heard {
  readonly word: Word;
  readonly text: string;
}

interface Work {
  readonly brief: JobBrief | null;
  readonly moves: number;
  readonly totalMs: number;
}

interface Driving {
  readonly work: Work;
  readonly accountId: string;
  readonly taskId: string;
  readonly targetId: string;
  readonly resumes: string | null;
  readonly direct: boolean;
  below: Driving | null;
  above: Driving | null;
  parked: boolean;
  backFrom: string | null;
  leave: () => void;
  goal: string;
  resumed: string | null;
  readonly abort: AbortController;
  readonly guidance: string[];
  listening: boolean;
  pause: PauseStage | null;
  interrupted: boolean;
  heard: Heard | null;
  wake: (() => void) | null;
  woken: boolean;
  clicked: Clicked | null;
  readonly fetched: Set<string>;
  made: string | null;
  readonly still: Set<string>;
  readonly orders: Map<EngineId, readonly string[]>;
  thinking: AbortController | null;
  glances: number;
  blocked: boolean;
  carryOn: boolean;
}

interface Clicked {
  readonly key: string;
  readonly move: string;
}

interface Thought {
  readonly id: string;
  readonly engine: EngineId;
  readonly observation: Observation;
  readonly guidance: number;
  readonly at: number;
  readonly stop: AbortController;
  readonly first: Promise<NextMove | null>;
  readonly reply: Promise<MoveReply>;
  next: NextMove | null;
}

interface Turn {
  doubted: string | null;
  lingering: string | null;
  readonly tries: Map<number, StepTries>;
  flopped: boolean;
  unlocking: string | null;
  unlocked: boolean;
  wondered: string | null;
  wonders: number;
  guess: Thought | null;
  missed: number;
  task: Task;
  readonly earlier: EarlierGoal | null;
  readonly unfinished: readonly EarlierGoal[];
  readonly recent: readonly RecentJob[];
  readonly prior: readonly PastMove[];
  history: readonly PastMove[];
  readonly target: Device;
  readonly memories: readonly MemoryContext[];
  readonly howto: FollowHowTo | null;
  replay: readonly ReplayStep[];
  replayed: number;
  onPath: boolean;
  start: ScreenOpen | null;
  page: string | null;
  readonly whole: boolean;
  last: ScreenMove["name"] | null;
  sure: ReplayStep[];
  sureOf: number;
  finish: string | null;
  deadline: number;
  spent: TokenUsage;
  budget: number;
  reached: number;
  failures: number;
  held: Held | null;
  hiccups: number;
  steps: readonly string[];
  on: number;
  approach: Approach | null;
  advisors: readonly AdvisorBrief[];
  asked: Set<string>;
  lessons: readonly Lesson[];
  skills: readonly SkillDraft[];
  failedWays: string[];
  rules: readonly string[];
  allowed: Set<number>;
  places: readonly SavedPlace[];
  ready: Ready | null;
}

type Held = "device" | "thinking" | "locked";

interface Ready {
  readonly observation: Observation;
  readonly at: number;
}

type Looked = { readonly kind: "seen"; readonly observation: Observation } | { readonly kind: "unseen"; readonly outcome: CommandOutcome; readonly detail: string };

const defaults: LoopLimits = {
  moves: screenLimits.moves,
  totalMs: 20 * 60_000,
  jobMoves: jobLimits.moves,
  jobMs: jobLimits.hoursADay * 60 * 60_000,
  failuresInARow: 3,
  spotClicks: 8,
  retryMs: 3000,
  graceMs: 15_000,
  recheckMs: 5000,
  quietMs: pauseLimits.quietSeconds * 1000,
  countdownMs: pauseLimits.countdownSeconds * 1000,
};

const thinkingHiccups: ReadonlySet<string> = new Set(["unavailable", "timeout", "rate_limited"]);

const lastingBlockers: ReadonlySet<BlockerKind> = new Set(["credit", "key"]);

interface Diagnosis {
  readonly blocker: BlockerKind | null;
  readonly balance: number | null;
}

const longestThinkingWaitMs = 30_000;

const rememberedBriefs = 50;

export const settleLooks = 2;
export const glancesPerMove = 2;
export const missesAllowed = 2;

const finishedAs: Record<CommandOutcome, MoveOutcome> = {
  done: "done",
  failed: "failed",
  refused: "refused",
  stopped: "stopped",
};

export const observeMs = 60_000;
export const readyMs = 5_000;
export const spotMs = 15_000;

export function moveMs(move: ScreenMove): number {
  switch (move.name) {
    case "type":
      return 30_000 + move.text.length * 150;
    case "open":
      return 45_000;
    case "pause":
      return move.seconds * 1000 + 5000;
    case "run":
      return screenLimits.runSeconds * 1000 + 15_000;
    case "secret":
      return screenLimits.sealedSeconds * 1000 + 30_000;
    case "click":
    case "key":
    case "scroll":
    case "shortcut":
    case "draw":
    case "read":
      return 30_000;
  }
}

type Kept = Pick<Observation, "reading" | "ran" | "changed">;

function keptOf(observation: Observation, kept: Kept): Kept {
  const still = observation.changed === null || observation.changed.includes(nothingChanged);
  return { reading: observation.reading ?? kept.reading, ran: observation.ran ?? kept.ran, changed: still ? (kept.changed ?? observation.changed) : observation.changed };
}

const notLooked: Observation = { picture: "", width: 1, height: 1, window: "", app: "", marks: [], focused: null, calm: true, open: [], downloads: null, changed: null, reading: null, ran: null, places: null };

export function startable(start: ScreenOpen | null, observation: Observation): ScreenOpen | null {
  if (start === null || start.window !== null) {
    return null;
  }
  const words = start.app.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  const running = observation.open.some(({ app }) => {
    const name = app.toLowerCase();
    return words.some((word) => name.includes(word) || word.includes(name));
  });
  return running ? null : start;
}

function intoClicked(move: ScreenMove, before: ScreenMove, observation: Observation): ScreenMove {
  if (move.name !== "type" || move.mark !== null || before.name !== "click" || before.mark === null) {
    return move;
  }
  return observation.marks[before.mark - 1]?.editable === true ? { ...move, mark: before.mark } : move;
}

export function sureSteps(then: readonly SureMove[], observation: Observation, first: ScreenMove): ReplayStep[] {
  const steps: ReplayStep[] = [];
  const front = broughtForward(first, observation);
  let before = first;
  for (const sure of then) {
    const made = sureScreenMove(sure);
    if (made === null || (front !== null && (made.name === "click" || (made.name === "type" && made.mark !== null)))) {
      break;
    }
    const move = intoClicked(made, before, observation);
    const target = front === null ? targetOf(move, observation) : { kind: null, name: null, window: front };
    steps.push({ number: steps.length + 1, said: sure.intent, note: null, move, effects: sure.effects, target });
    before = move;
  }
  return steps;
}

function broughtForward(move: ScreenMove, observation: Observation): string | null {
  if (move.name !== "open" || move.window === null) {
    return null;
  }
  const title = observation.open.find((window) => window.number === move.window)?.title.trim() ?? "";
  return title === "" ? null : title;
}

export function scrollsBack(move: ScreenMove, past: readonly PastMove[]): boolean {
  const last = past.slice(-3);
  if (move.name !== "scroll" || last.length < 3) {
    return false;
  }
  const directions = [...last.map((made) => (made.move.name === "scroll" && made.outcome === "done" ? made.move.direction : null)), move.direction];
  return directions.every((direction, index) => direction !== null && (index === 0 || direction !== directions[index - 1]));
}

const clickedName = /mark \d+ '([^']*)'/;

const levelRank: Readonly<Record<EngineLevel, number>> = { simple: 0, everyday: 1, advanced: 2 };

const levelUp: Readonly<Record<EngineLevel, EngineLevel | null>> = { simple: "everyday", everyday: "advanced", advanced: null };

export function strongerEngine(engine: EngineId, available: Availability, balance: number, needs: EngineLevel | null = null): EngineSpec | null {
  const current = engines[engine].level;
  const level = needs === null ? levelUp[current] : levelRank[needs] > levelRank[current] ? needs : null;
  if (level === null || balance <= 0) {
    return null;
  }
  const stronger = Object.values(engines)
    .filter((candidate) => candidate.level === level && available.has(candidate.id))
    .sort((left, right) => left.typical_power - right.typical_power);
  return stronger[0] ?? null;
}

function faceOf({ id, name, level }: EngineSpec): StuckEngine {
  return { id, name, level };
}

function makesRoom({ above, direct }: Driving, task: Pick<Task, "status">): boolean {
  return above !== null && !(direct && task.status === "running");
}

function heardFrom(driving: Driving): Heard | null {
  const { heard } = driving;
  driving.heard = null;
  return heard;
}

export function pauseQuestion(stage: PauseStage): GoalQuestion {
  switch (stage) {
    case "yours":
      return { question: youFirstWords, choices: [leaveChoice, goOnNowChoice], stuck: null, pause: stage };
    case "soon":
      return { question: soonWords, choices: [waitChoice, goOnChoice], stuck: null, pause: stage };
    case "held":
      return { question: heldWords, choices: [leaveChoice, goOnChoice], stuck: null, pause: stage };
  }
}

export function same(text: string, choice: string | null): boolean {
  return choice !== null && text.trim().toLowerCase() === choice.toLowerCase();
}

function guardedDone(history: readonly PastMove[]): string[] {
  return history
    .filter((made) => made.outcome === "done")
    .map((made) => made.intent)
    .slice(-guardLimits.done);
}

function clickedAt(made: PastMove): string | null {
  if (made.outcome !== "done" || made.move.name !== "click") {
    return null;
  }
  const { point } = made.move;
  return point !== null ? `${point.x},${point.y}` : (clickedName.exec(made.detail)?.[1] || null);
}

export function clicksAround(move: ScreenMove, observation: Observation, past: readonly PastMove[]): boolean {
  const last = past.slice(-4);
  if (move.name !== "click" || last.length < 4) {
    return false;
  }
  const next = move.point !== null ? `${move.point.x},${move.point.y}` : move.mark === null ? null : observation.marks[move.mark - 1]?.name || null;
  const [first, second, third, fourth] = last.map(clickedAt);
  return next !== null && first === next && third === next && second !== null && fourth !== null && second !== next && fourth !== next;
}

const spotReach = 10;
const spotTries = 2;
const spotsRecent = 8;

export function sinceTyping(past: readonly PastMove[]): readonly PastMove[] {
  return past.slice(past.findLastIndex(({ move, outcome }) => outcome === "done" && (move.name === "type" || move.name === "open")) + 1);
}

const retypedFrom = 20;
const retypedTries = 2;

export function typedAgain(move: ScreenMove, past: readonly PastMove[]): boolean {
  return move.name === "type" && move.enter && move.text.length >= retypedFrom && past.filter((made) => made.outcome === "done" && made.move.name === "type" && made.move.enter && made.move.text === move.text).length >= retypedTries;
}

export function spotsClicked(past: readonly PastMove[]): ScreenPoint[] {
  return past.flatMap(({ move, outcome }) => (outcome === "done" && move.name === "click" && move.point !== null ? [move.point] : []));
}

export function pressedAgain(point: ScreenPoint, spots: readonly ScreenPoint[]): boolean {
  return spots.slice(-spotsRecent).filter((spot) => Math.abs(spot.x - point.x) <= spotReach && Math.abs(spot.y - point.y) <= spotReach).length >= spotTries;
}

export const sameBoxTries = 4;

function boxOf(made: PastMove): string | null | undefined {
  if (made.move.name === "key" || made.outcome === "refused" || made.outcome === "declined" || made.outcome === "stopped") {
    return undefined;
  }
  if ((made.move.name !== "click" && made.move.name !== "type") || made.move.mark === null) {
    return null;
  }
  return clickedName.exec(made.detail)?.[1]?.trim().toLowerCase() || null;
}

export function worksSameBox(move: ScreenMove, observation: Observation, past: readonly PastMove[]): boolean {
  if ((move.name !== "click" && move.name !== "type") || move.mark === null) {
    return false;
  }
  const name = observation.marks[move.mark - 1]?.name.trim().toLowerCase() ?? "";
  let tries = 0;
  let typed = move.name === "type";
  for (const made of past.toReversed()) {
    const box = boxOf(made);
    if (box === undefined) {
      continue;
    }
    if (name === "" || box !== name) {
      return false;
    }
    tries += 1;
    typed ||= made.move.name === "type";
    if (tries >= sameBoxTries) {
      return typed;
    }
  }
  return false;
}

export function besideGreyed(move: ScreenMove, intent: string, { marks, greyed }: Pick<Observation, "marks" | "greyed">): string | null {
  const pointed = move.name === "click" && move.mark !== null ? (marks[move.mark - 1]?.name.trim() ?? "") : "";
  const says = (name: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(intent);
  if (pointed === "" || says(pointed)) {
    return null;
  }
  const wanted = (greyed ?? []).find((name) => says(name) && !marks.some((mark) => mark.name.trim().toLowerCase() === name.toLowerCase()));
  return wanted === undefined ? null : greyedWords(wanted, pointed);
}

const namedFile = /[\p{L}\p{N}_-]\.(?=[a-z\d]*[a-z])[a-z\d]{2,5}(?![\p{L}\p{N}])/iu;

export function dragsFile(move: ScreenMove, intent: string, { app }: Pick<Observation, "app">): boolean {
  return move.name === "draw" && move.path.length > 1 && (app.toLowerCase() === "explorer" || namedFile.test(intent));
}

const nothingBeyond = "Nothing beyond it changed";

export function deadSpot(point: ScreenPoint, past: readonly PastMove[]): boolean {
  return past.some(({ move, outcome, detail }) => outcome === "done" && move.name === "click" && move.point !== null && detail.includes(nothingBeyond) && Math.abs(move.point.x - point.x) <= spotReach && Math.abs(move.point.y - point.y) <= spotReach);
}

const windowHops = 4;
const hopsRecent = 6;

export function betweenWindows(move: ScreenMove, past: readonly PastMove[]): boolean {
  const hops = (made: ScreenMove): boolean => made.name === "open" && made.window !== null;
  return hops(move) && past.filter(({ outcome }) => outcome === "done").slice(-hopsRecent).filter((made) => hops(made.move)).length >= windowHops;
}

export function clickedKey(move: ScreenMove, observation: Observation): string | null {
  const name = move.name === "click" && move.mark !== null ? (observation.marks[move.mark - 1]?.name.trim().toLowerCase() ?? "") : "";
  return name === "" ? null : `${observation.window}\n${name}`;
}

export function sameMoveKey(move: ScreenMove): string | null {
  return move.name === "pause" ? null : JSON.stringify(move, (_, value: unknown) => (value !== null && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value));
}

export function noteStill(made: string | null, changed: readonly string[] | null, still: Set<string>): void {
  if (changed === null) {
    return;
  }
  if (!changed.includes(nothingChanged)) {
    still.clear();
  } else if (made !== null) {
    still.add(made);
  }
}

export interface StepTries {
  readonly lately: readonly boolean[];
  readonly told: boolean;
  readonly wasted: number;
}

const triesSeen = 8;
const triesWasted = 4;

export function triedStep({ lately, told, wasted }: StepTries = { lately: [], told: false, wasted: 0 }, moved: boolean): StepTries {
  const seen = [...lately, moved].slice(-triesSeen);
  return { lately: seen, told: told || seen.filter((one) => !one).length >= triesWasted, wasted: told && !moved ? wasted + 1 : wasted };
}

export function countsAsTry({ changed, ran }: Pick<Observation, "changed" | "ran">, flopped: boolean): boolean {
  return flopped || (changed !== null && ran === null && !changed.includes(pictureChanged));
}

export function triedEnough({ wasted }: StepTries): boolean {
  return wasted >= triesWasted;
}

export function fetchedAgain(move: ScreenMove, observation: Observation, fetched: ReadonlySet<string>): string | null {
  const key = clickedKey(move, observation);
  return key !== null && fetched.has(key) ? fetchedAgainWords(observation.downloads?.finished ?? []) : null;
}

export function checklistOf(steps: readonly string[], on: number): ChecklistStep[] {
  return steps.map((words, index) => ({ words, state: index + 1 < on ? "done" : index + 1 === on ? "now" : "next" }));
}

function leftUndone(turn: Turn, observation: Observation): boolean {
  return turn.task.direct && turn.last !== "type" && observation.changed?.includes(nothingChanged) === true;
}

function isComputer(device: Device): boolean {
  return device.type === "computer" && device.status !== "revoked" && device.capabilities.screen_control;
}

function recent(left: Device, right: Device): number {
  return (right.last_seen_at ?? "").localeCompare(left.last_seen_at ?? "");
}

export class GoalLoop {
  readonly #options: LoopOptions;
  readonly #limits: LoopLimits;
  readonly #awaiting = new Map<string, Awaiting>();
  readonly #driving = new Map<string, Driving>();
  readonly #resuming = new Map<string, string>();
  readonly #briefs = new Map<string, JobBrief>();
  readonly #locked = new Set<string>();

  constructor(options: LoopOptions) {
    this.#options = options;
    this.#limits = { ...defaults, ...options.limits };
    options.closing.addEventListener("abort", () => this.#shutdown(), { once: true });
  }

  async target(device: DeviceRef): Promise<Device | null> {
    const { identity, hub } = this.#options;
    const devices = await identity.devices(device.account_id);
    const chosen = devices.find((candidate) => candidate.in_use);
    if (chosen !== undefined) {
      return isComputer(chosen) ? chosen : null;
    }
    const able = devices.filter((candidate) => isComputer(candidate) && hub.canAct(candidate.id));
    return able.find((candidate) => candidate.id === device.id) ?? able.sort(recent)[0] ?? null;
  }

  async begin(device: DeviceRef, goal: string, target: Device, requestId: string, resumes: string | null = null, direct = false, spoken = false, job = false): Promise<Task> {
    const task = await this.#options.goals.begin(device, target.id, goal, requestId, direct, spoken, job);
    if (resumes !== null) {
      this.#resuming.set(task.id, resumes);
    }
    return task;
  }

  resumable(accountId: string): Promise<Resumable[]> {
    return this.#options.goals.resumable(accountId);
  }

  run(task: Task, target: Device, requestId: string, needs: EngineLevel | null = null, start: ScreenOpen | null = null, whole = false, page: string | null = null, brief: JobBrief | null = null): void {
    if (this.#driving.has(task.id)) {
      return;
    }
    const resumes = this.#resuming.get(task.id) ?? null;
    this.#resuming.delete(task.id);
    const work = this.#work(task.id, brief ?? (resumes === null ? null : (this.#briefs.get(resumes) ?? null)));
    const driving: Driving = { work, accountId: task.account_id, taskId: task.id, targetId: target.id, resumes, direct: task.direct, below: null, above: null, parked: false, backFrom: null, leave: () => undefined, goal: task.request_text, resumed: null, abort: new AbortController(), guidance: [], listening: false, pause: null, interrupted: false, heard: null, wake: null, woken: false, clicked: null, fetched: new Set(), made: null, still: new Set(), orders: new Map(), thinking: null, glances: 0, blocked: false, carryOn: false };
    this.#putOnTop(driving);
    this.#driving.set(task.id, driving);
    const driven = this.#drive(driving, task, target, requestId, needs, start, whole, page)
      .catch((error: unknown) => this.#crashed(driving, error, requestId))
      .finally(() => {
        this.#unblock(driving);
        this.#driving.delete(task.id);
        this.#takeOut(driving);
      });
    this.#options.track(driven);
  }

  #work(taskId: string, brief: JobBrief | null): Work {
    if (brief === null) {
      return { brief, moves: this.#limits.moves, totalMs: this.#limits.totalMs };
    }
    this.#briefs.set(taskId, brief);
    for (const oldest of [...this.#briefs.keys()].slice(0, -rememberedBriefs)) {
      this.#briefs.delete(oldest);
    }
    return { brief, moves: this.#limits.jobMoves, totalMs: this.#limits.jobMs };
  }

  async inHand(targetId: string): Promise<string | null> {
    const front = this.#front(targetId);
    const task = front === null || front.direct ? null : await this.#options.goals.state(front.accountId, front.taskId);
    return task === null ? null : (task.title ?? task.request_text);
  }

  async working(accountId: string): Promise<WorkingJob[]> {
    const jobs = [...this.#driving.values()].filter((driving) => driving.accountId === accountId).reverse().slice(0, workingLimits.jobs);
    return (await Promise.all(jobs.map((driving) => this.#progress(driving)))).filter((job) => job !== null);
  }

  hear(taskId: string, text: string, word: Word): string {
    const driving = this.#driving.get(taskId);
    if (driving === undefined) {
      return "I am not working on that any more. Tell me what you would like done.";
    }
    if (driving.listening) {
      driving.heard = { word, text };
      this.#wake(driving);
      if (driving.pause !== null && same(text, waitChoice)) {
        return heldWords;
      }
      return word === "no" ? stopHereWords(driving.resumed ?? driving.goal) : word === "yes" ? carryOnWords : answeredWords;
    }
    this.#guide(driving, text);
    return guidedWords;
  }

  interrupted(deviceId: string, taskId: string): boolean {
    const driving = this.#driving.get(taskId);
    if (driving === undefined || driving.targetId !== deviceId) {
      return false;
    }
    if (driving.blocked) {
      return true;
    }
    if (!driving.listening || driving.pause !== null) {
      driving.interrupted = true;
    }
    if (driving.pause === "soon") {
      this.#wake(driving);
    }
    return true;
  }

  stirred(deviceId: string, taskId: string): boolean {
    const driving = this.#driving.get(taskId);
    if (driving === undefined || driving.targetId !== deviceId) {
      return false;
    }
    if (driving.thinking !== null && driving.glances < glancesPerMove) {
      driving.glances += 1;
      driving.thinking.abort();
    }
    return true;
  }

  async reload(accountId: string, taskId: string): Promise<Blocker | null | undefined> {
    const driving = this.#driving.get(taskId);
    if (driving === undefined || driving.accountId !== accountId || !driving.blocked) {
      return undefined;
    }
    const found = await this.#diagnose(driving);
    return found.blocker === null || found.blocker === "models" ? null : { kind: found.blocker, task_id: taskId, balance: found.balance };
  }

  resume(accountId: string, taskId: string): boolean {
    const driving = this.#driving.get(taskId);
    if (driving === undefined || driving.accountId !== accountId || !driving.blocked) {
      return false;
    }
    driving.carryOn = true;
    this.#wake(driving);
    return true;
  }

  answered(taskId: string): void {
    const driving = this.#driving.get(taskId);
    if (driving !== undefined) {
      this.#wake(driving);
    }
  }

  halted(taskIds: readonly string[]): void {
    for (const taskId of taskIds) {
      const driving = this.#driving.get(taskId);
      if (driving !== undefined) {
        driving.abort.abort();
        this.#wake(driving);
      }
    }
  }

  report(device: DeviceRef, report: CommandReport): boolean {
    return this.#settle(device, report.command_id, { kind: "report", outcome: report.outcome, detail: report.detail ?? report.outcome, observation: report.observation ?? null });
  }

  observed(device: DeviceRef, report: ObservationReport): boolean {
    return this.#settle(device, report.command_id, { kind: "observation", observation: report.observation });
  }

  spotted(device: DeviceRef, report: SpotReport): boolean {
    return this.#settle(device, report.command_id, { kind: "spot", spot: report.spot });
  }

  deviceBack(deviceId: string): void {
    for (const driving of this.#driving.values()) {
      if (driving.targetId === deviceId) {
        this.#wake(driving);
      }
    }
  }

  deviceLock(deviceId: string, locked: boolean): void {
    if (locked) {
      this.#locked.add(deviceId);
      return;
    }
    this.#locked.delete(deviceId);
    this.deviceBack(deviceId);
  }

  deviceLost(deviceId: string): void {
    this.#locked.delete(deviceId);
    for (const awaiting of [...this.#awaiting.values()]) {
      if (awaiting.deviceId === deviceId) {
        awaiting.settle({ kind: "lost", detail: "The computer went offline before it answered." });
      }
    }
  }

  async #drive(driving: Driving, started: Task, target: Device, requestId: string, needs: EngineLevel | null, start: ScreenOpen | null, whole: boolean, page: string | null): Promise<void> {
    const { memory, goals } = this.#options;
    const carried = driving.resumes === null ? null : await goals.carried(started.account_id, driving.resumes).catch(() => null);
    const task = carried === null ? started : await this.#carryOver(driving, started, carried);
    const [recalled, earlier, unfinished, recent, howto, replay, advisors, lessons, rules, known] = await Promise.all([
      memory.recall(task.account_id, task.request_text, requestId).catch(() => ({ memories: [], usage: nothingUsed })),
      this.#options.goals.earlier(task.account_id, task.id).catch(() => null),
      this.#options.goals.unfinished(task.account_id, task.id).catch(() => []),
      this.#options.goals.recent(task.account_id, task.id).catch(() => []),
      this.#options.followed(task.account_id, task.id).catch(() => null),
      task.moves === 0 && carried === null ? this.#options.replay(task.account_id, task.id).catch(() => []) : Promise.resolve([]),
      this.#options.advisors(task.account_id).catch(() => []),
      this.#options.goals.lessons(task.account_id, task.id).catch(() => []),
      this.#options.rules(task.account_id).catch(() => []),
      this.#options.skills(task.account_id, task.request_text, requestId).catch(() => ({ skills: [], usage: nothingUsed })),
    ]);
    if (known.skills.length > 0) {
      this.#options.log.info({ skills: known.skills.map((skill) => skill.name) }, "using skills for this job");
    }
    const turn: Turn = {
      doubted: null,
      lingering: null,
      tries: new Map(),
      flopped: false,
      unlocking: null,
      unlocked: false,
      wondered: null,
      wonders: 0,
      guess: null,
      missed: 0,
      task,
      earlier,
      unfinished: unfinished.filter((left) => left.goal !== driving.goal && left.goal !== driving.resumed),
      recent,
      prior: carried?.moves ?? [],
      history: carried?.moves ?? [],
      target,
      memories: recalled.memories.slice(0, 40),
      howto,
      replay,
      replayed: 0,
      onPath: true,
      start: carried === null && howto === null && replay.length === 0 ? start : null,
      page: carried === null && replay.length === 0 ? page : null,
      whole,
      last: null,
      sure: [],
      sureOf: 0,
      finish: null,
      deadline: Date.now() + driving.work.totalMs,
      spent: addUsage(recalled.usage, known.usage),
      budget: driving.work.moves,
      reached: 0,
      failures: 0,
      held: null,
      hiccups: 0,
      steps: task.checklist.map((step) => step.words),
      on: Math.max(1, task.checklist.findIndex((step) => step.state !== "done") + 1 || task.checklist.length + 1),
      approach: null,
      advisors,
      asked: new Set(),
      lessons,
      skills: known.skills,
      failedWays: [],
      rules,
      allowed: new Set(),
      places: [],
      ready: null,
    };
    await this.#room(driving);
    turn.deadline = Date.now() + driving.work.totalMs;
    turn.reached = turn.on;
    const named = task.title === null && howto !== null ? await goals.track(task.account_id, task.id, task.checklist, howto.name).catch(() => null) : null;
    if (named !== null) {
      turn.task = named;
      this.#options.publishTask(named.account_id, uuidv7(), named);
    }
    if (needs !== null && !(await this.#offer(driving, turn, "big_job", needs))) {
      return;
    }
    while (await this.#open(driving, turn)) {
      if (Date.now() > turn.deadline) {
        await this.#end(driving, turn, "failed", timeUpWords(turn.task, Math.round(driving.work.totalMs / 60_000)), endBriefs.time);
        return;
      }
      if (turn.task.moves >= turn.budget && turn.on > turn.reached && turn.task.moves < this.#limits.jobMoves) {
        turn.reached = turn.on;
        turn.budget = turn.task.moves + driving.work.moves;
        turn.deadline = Date.now() + driving.work.totalMs;
        continue;
      }
      if (turn.task.moves >= turn.budget) {
        if (!(await this.#keepGoing(driving, turn))) {
          return;
        }
        continue;
      }
      if (!(await this.#step(driving, turn))) {
        return;
      }
    }
  }

  async #carryOver(driving: Driving, task: Task, carried: Carried): Promise<Task> {
    driving.resumed = carried.goal;
    driving.guidance.push(...carried.said);
    driving.guidance.splice(0, Math.max(0, driving.guidance.length - screenLimits.guidance));
    const tracked = await this.#options.goals.track(task.account_id, task.id, carried.checklist, carried.title).catch(() => null);
    if (tracked === null) {
      return task;
    }
    this.#options.publishTask(task.account_id, uuidv7(), tracked);
    return tracked;
  }

  async #step(driving: Driving, turn: Turn): Promise<boolean> {
    const { log } = this.#options;
    if (driving.interrupted) {
      return this.#youFirst(driving, turn);
    }
    if (this.#locked.has(turn.target.id)) {
      return this.#unlock(driving, turn);
    }
    if (turn.page !== null) {
      const file = turn.page;
      turn.page = null;
      return this.#move(driving, turn, notLooked, null, startSeenWords, { kind: "move", intent: `Read ${placeWords(file)}`, effects: [], move: { name: "read", file }, then: [], finish: null, rule: null });
    }
    const looked = await this.#look(driving, turn);
    if (looked.kind === "unseen") {
      if (turn.guess !== null) {
        void this.#rest(turn, turn.guess);
        turn.guess = null;
      }
      if (looked.outcome === "stopped") {
        return false;
      }
      return this.#offline(turn) ? this.#reconnect(driving, turn) : this.#failed(driving, turn, `I could not look at the screen: ${looked.detail}`);
    }
    const { observation } = looked;
    if (observation.places !== null) {
      turn.places = observation.places;
    }
    await this.#noteFetched(driving, turn, observation);
    noteStill(driving.made, observation.changed, driving.still);
    driving.made = null;
    const step = driving.work.brief === null ? undefined : turn.steps[turn.on - 1];
    if (step !== undefined && countsAsTry(observation, turn.flopped)) {
      const tries = triedStep(turn.tries.get(turn.on), !turn.flopped && observation.changed?.includes(nothingChanged) !== true);
      turn.tries.set(turn.on, tries);
      turn.lingering = tries.told ? step : null;
      if (triedEnough(tries)) {
        return this.#alone(driving, turn, `"${step}" did not work in any way I tried.`, endBriefs.failing);
      }
    } else {
      turn.lingering = null;
    }
    turn.flopped = false;
    const picture = thumbnailOf(observation.picture);
    const start = startable(turn.start, observation);
    turn.start = null;
    if (start !== null) {
      const carried = await this.#move(driving, turn, observation, picture, startSeenWords, { kind: "move", intent: startIntent(start), effects: [], move: start, then: [], finish: null, rule: null });
      turn.finish = carried && turn.failures === 0 && turn.task.direct && turn.whole ? openedWords(start) : null;
      return carried;
    }
    const known = this.#known(driving, turn, observation);
    if (known !== null) {
      const carried = await this.#move(driving, turn, observation, picture, replaySeenWords(turn.replayed, turn.replay.length), known);
      if (turn.failures > 0) {
        turn.replay = [];
      } else if (carried) {
        await this.#byHeart(driving, turn);
      }
      return carried;
    }
    const sure = this.#sure(turn, observation);
    if (sure !== null) {
      const carried = await this.#move(driving, turn, observation, picture, sureSeenWords(turn.sureOf - turn.sure.length, turn.sureOf), sure);
      if (turn.failures > 0) {
        turn.sure = [];
        turn.finish = null;
      }
      return carried;
    }
    const finish = turn.finish;
    turn.finish = null;
    if (finish !== null && turn.failures === 0 && !leftUndone(turn, observation)) {
      await this.#options.advisorsHelped(driving.accountId, [...turn.asked]).catch(() => undefined);
      await this.#end(driving, turn, "completed", goalDoneWords(turn.task, finish), null, `Done. ${doneAnswer(turn.task, finish)}`);
      return false;
    }
    const guess = this.#kept(driving, turn, observation);
    const engine = guess?.engine ?? (await this.#admit(driving, turn));
    if (engine === null) {
      return false;
    }
    let thought = guess;
    let first: NextMove | null;
    let reply: MoveReply | null = null;
    try {
      thought ??= await this.#think(driving, turn, engine, observation);
      driving.thinking = thought.stop;
      if (makesRoom(driving, turn.task)) {
        thought.stop.abort();
      }
      first = await thought.first;
      if (first === null) {
        reply = await thought.reply;
      }
    } catch (error) {
      if (driving.abort.signal.aborted || this.#options.closing.aborted) {
        return false;
      }
      if (thought?.stop.signal.aborted === true) {
        log.info({ task_id: driving.taskId }, driving.above === null ? "another window came to the front while the brain was thinking, so VENOM looks again" : "the user asked for something else, so VENOM stops thinking about this job and makes room");
        return true;
      }
      log.warn({ err: error, task_id: driving.taskId }, "the brain could not choose a move");
      if (error instanceof BrainError) {
        return this.#thinkAgain(driving, turn, error.problem === "timeout" ? slowThinkingWords : lostThinkingWords);
      }
      return this.#stumbled(driving, turn);
    } finally {
      driving.thinking = null;
    }
    driving.glances = 0;
    const rest = first === null ? null : this.#rest(turn, thought);
    if (reply !== null) {
      await this.#charge(turn, thought.id, engine, reply.type === "chosen" ? reply.model : null, reply.usage);
    }
    if (reply?.type === "failed") {
      log.warn({ task_id: driving.taskId, reason: reply.reason, detail: reply.detail }, "the brain did not choose a move");
      if (thinkingHiccups.has(reply.reason)) {
        return this.#thinkAgain(driving, turn, reply.reason === "timeout" ? slowThinkingWords : reply.reason === "rate_limited" ? busyThinkingWords : lostThinkingWords);
      }
      if (reply.reason === "refused") {
        const waited = await this.#stuck(driving, turn, reply.detail, lastingBlockers);
        if (waited === null) {
          await this.#end(driving, turn, "failed", goalPowerWords(turn.task, reply.detail), endBriefs.power, reply.detail);
          return false;
        }
        return waited;
      }
      return this.#stumbled(driving, turn);
    }
    if (turn.held === "thinking" && !(await this.#resume(driving, turn, backThinkingWords))) {
      return false;
    }
    if (driving.interrupted) {
      return this.#youFirst(driving, turn);
    }
    const chosen = first ?? (reply?.type === "chosen" ? reply.next : null);
    const fitting = chosen === null ? null : thought.observation === observation ? chosen : carriedOver(chosen, thought.observation, observation);
    if (chosen === null || fitting === null) {
      this.#missed(turn, null);
      return true;
    }
    if (fitting.next.kind === "move" && makesRoom(driving, turn.task)) {
      return true;
    }
    if (guess !== null) {
      log.info({ task_id: driving.taskId, saved_ms: Date.now() - guess.at }, "a thought prepared ahead still fits the screen, so VENOM uses it");
    }
    const { seen, next } = fitting;
    if (next.kind === "done" && turn.task.moves === 0 && turn.doubted === null && !turn.task.direct) {
      turn.doubted = next.answer;
      log.info({ task_id: driving.taskId }, "the brain said done before it made a single move, so VENOM looks again and asks for proof on the screen");
      return true;
    }
    if (next.kind === "ask" && driving.work.brief !== null) {
      turn.wondered = next.question;
      turn.wonders += 1;
      log.info({ task_id: driving.taskId, question: next.question }, "the brain wanted to ask during a job, so VENOM lets it settle this itself");
      return turn.wonders < this.#limits.failuresInARow || this.#alone(driving, turn, `it needed your answer to this: ${next.question}`, endBriefs.alone);
    }
    turn.wondered = null;
    turn.wonders = 0;
    if (next.kind === "move" && next.move.name === "secret" && driving.work.brief !== null && !turn.unlocked) {
      turn.unlocking = next.move.asking;
      turn.unlocked = true;
      log.info({ task_id: driving.taskId, asking: next.move.asking }, "a job came to a password, so VENOM first checks that it is in the account she named");
      return true;
    }
    turn.unlocking = null;
    await this.#follow(driving, turn, fitting);
    switch (next.kind) {
      case "done":
        await this.#options.advisorsHelped(driving.accountId, [...turn.asked]).catch(() => undefined);
        await this.#end(driving, turn, "completed", goalDoneWords(turn.task, next.answer), next.brief, `Done. ${doneAnswer(turn.task, next.answer)}`);
        return false;
      case "cannot":
        await this.#end(driving, turn, "failed", goalCannotWords(turn.task, next.reason), next.brief, next.reason);
        return false;
      case "ask":
        return this.#listen(driving, turn, next.question, next.choices ?? []);
      case "move": {
        const carried = await this.#move(driving, turn, observation, picture, seen, next);
        const whole = rest === null || !carried ? chosen : await this.#unlessHeld(driving, turn, rest);
        if (whole !== null && whole !== chosen && carried) {
          await this.#follow(driving, turn, whole);
        }
        const plan = carried && turn.failures === 0 && whole?.next.kind === "move" ? whole.next : null;
        turn.sure = plan === null ? [] : sureSteps(plan.then, thought.observation, plan.move);
        turn.sureOf = turn.sure.length;
        turn.finish = plan !== null && turn.sure.length === plan.then.length ? plan.finish : null;
        return carried;
      }
    }
  }

  async #think(driving: Driving, turn: Turn, engine: EngineId, observation: Observation): Promise<Thought> {
    const { brain, goals, closing } = this.#options;
    const id = uuidv7();
    const stop = new AbortController();
    const request = MoveRequest.parse({
      request_id: id,
      account_id: driving.accountId,
      engine,
      order: await this.#order(driving, engine),
      goal: driving.goal,
      resumed: driving.resumed,
      holding: driving.below?.goal ?? null,
      back_from: driving.backFrom,
      earlier: turn.earlier,
      unfinished: turn.unfinished,
      recent: [...turn.recent],
      direct: turn.task.direct,
      doubted: turn.doubted,
      lingering: turn.lingering,
      unlocking: turn.unlocking,
      wondered: turn.wondered,
      moves: (turn.history = [...turn.prior, ...(await goals.history(driving.accountId, driving.taskId))].slice(-screenLimits.moves)),
      guidance: driving.guidance,
      memories: turn.memories,
      howto: turn.howto,
      checklist: turn.task.checklist,
      approach: turn.approach,
      advisors: [...turn.advisors],
      lessons: [...turn.lessons],
      skills: [...turn.skills],
      brief: driving.work.brief,
      rules: [...turn.rules],
      places: [...turn.places],
      observation,
    });
    const opening = Promise.withResolvers<NextMove | null>();
    const reply = brain.move(request, AbortSignal.any([driving.abort.signal, closing, stop.signal]), opening.resolve);
    const thought: Thought = { id, engine, observation, guidance: driving.guidance.length, at: Date.now(), stop, first: opening.promise, reply, next: null };
    void opening.promise.then((next) => {
      thought.next ??= next;
    });
    reply.then(
      (answer) => {
        thought.next ??= answer.type === "chosen" ? answer.next : null;
        opening.resolve(null);
      },
      () => opening.resolve(null),
    );
    return thought;
  }

  async #guess(driving: Driving, turn: Turn, observation: Observation): Promise<void> {
    const planned = turn.start !== null || turn.page !== null || turn.sure.length > 0 || turn.finish !== null || turn.replay[turn.replayed] !== undefined;
    if (planned || turn.guess !== null || turn.missed >= missesAllowed || driving.interrupted || (observation.downloads?.started ?? 0) > 0) {
      return;
    }
    const engine = await this.#options.power.admit(driving.accountId, await this.#options.availableEngines()).catch(() => null);
    turn.guess = engine === null ? null : await this.#think(driving, turn, engine, observation);
  }

  #kept(driving: Driving, turn: Turn, observation: Observation): Thought | null {
    const { guess } = turn;
    turn.guess = null;
    if (guess === null || (guess.guidance === driving.guidance.length && sameScreen(guess.observation, observation))) {
      return guess;
    }
    this.#missed(turn, guess);
    return null;
  }

  #missed(turn: Turn, guess: Thought | null): void {
    turn.missed += 1;
    if (guess !== null) {
      void this.#rest(turn, guess);
    }
    this.#options.log.info({ task_id: turn.task.id, missed: turn.missed }, turn.missed < missesAllowed ? "a thought prepared ahead no longer fits the screen, so VENOM thinks again" : "thoughts prepared ahead missed too often, so VENOM stops preparing them for this job");
  }

  async #rest(turn: Turn, thought: Thought): Promise<NextMove | null> {
    const reply = await thought.reply.catch(() => null);
    if (reply === null) {
      return null;
    }
    await this.#charge(turn, thought.id, thought.engine, reply.type === "chosen" ? reply.model : null, reply.usage);
    return reply.type === "chosen" ? reply.next : null;
  }

  #sure(turn: Turn, observation: Observation): MakeMove | null {
    const step = turn.sure.shift();
    const known = step === undefined ? null : knownMove(step, observation);
    if (known === null) {
      turn.sure = [];
      if (step !== undefined) {
        turn.finish = null;
      }
    }
    return known;
  }

  #known(driving: Driving, turn: Turn, observation: Observation): MakeMove | null {
    const first = turn.replay[turn.replayed];
    if (first !== undefined && focusOnly(first, turn.replay[turn.replayed + 1], observation)) {
      turn.replayed += 1;
    }
    const step = turn.replay[turn.replayed];
    if (step === undefined || step.note !== null || driving.guidance.length > 0) {
      turn.replay = [];
      return null;
    }
    const place = placeOf(turn.replay, turn.replayed, observation, turn.onPath);
    turn.onPath = place !== null;
    if (place === null) {
      return null;
    }
    turn.replayed = place.at + 1;
    return place.move;
  }

  async #move(driving: Driving, turn: Turn, observation: Observation, picture: Thumbnail | null, seen: string, choice: MakeMove): Promise<boolean> {
    const { goals, tasks } = this.#options;
    const aimed = driving.work.brief !== null && choice.move.name === "click" ? choice.move.point : null;
    const past = driving.work.brief === null ? [] : await goals.history(driving.accountId, driving.taskId);
    const spots = aimed === null ? [] : spotsClicked(sinceTyping(past));
    if (spots.length >= this.#limits.spotClicks) {
      return this.#alone(driving, turn, manyClicksWords(spots.length), endBriefs.failing);
    }
    const toggled = aimed !== null && pressedAgain(aimed, spots) ? toggledWords : null;
    const retyped = driving.work.brief !== null && choice.move.name === "type" && typedAgain(choice.move, past) ? retypedWords : null;
    const dragged = driving.work.brief !== null && dragsFile(choice.move, choice.intent, observation) ? draggedWords : null;
    const hopped = betweenWindows(choice.move, past) ? betweenWords : null;
    const dead = aimed !== null && deadSpot(aimed, sinceTyping(past)) ? deadSpotWords : null;
    const guarded = handsOff(choice.move, observation) ?? besideGreyed(choice.move, choice.intent, observation) ?? dragged ?? hopped ?? dead ?? toggled ?? retyped;
    const again = guarded === null ? fetchedAgain(choice.move, observation, driving.fetched) : null;
    const files = observation.downloads?.finished ?? [];
    if (again !== null && files.length > 0) {
      return this.#fetchedDone(driving, turn, observation, picture, seen, choice, again, files);
    }
    const made = sameMoveKey(choice.move);
    const still = made !== null && driving.still.has(made) ? stillWords : null;
    const circling = guarded === null ? (again ?? still ?? (await this.#circling(driving, choice.move, observation))) : null;
    const kept = guarded ?? circling;
    if (kept !== null) {
      return this.#heldBack(driving, turn, observation, picture, seen, choice, kept, circling !== null);
    }
    const point = choice.move.name === "click" ? choice.move.point : null;
    const spot = point === null ? null : await this.#spot(driving, turn, point);
    const { confirmation_strictness } = await tasks.settings(driving.accountId);
    const judged = judgeMove(choice, observation, confirmation_strictness, spot);
    const named = choice.rule !== null && turn.rules[choice.rule - 1] !== undefined && !turn.allowed.has(choice.rule) ? choice.rule : null;
    const flagged = named ?? (judged.verdict === "go" && choice.move.name !== "pause" ? await this.#guard(driving, turn, choice, observation) : null);
    const ruled = flagged === null ? null : flagged === "unchecked" ? unguardedWords : ownRuleWords(turn.rules[flagged - 1] ?? "");
    const judgement =
      judged.verdict !== "go" ? judged
      : ruled !== null ? { ...judged, verdict: "ask" as const, because: [ruled] }
      : turn.howto?.step_by_step === true && choice.move.name !== "pause" ? { ...judged, verdict: "ask" as const, because: [stepByStepWords] }
      : judged;
    const proposed = await goals.propose(
      driving.accountId,
      driving.taskId,
      {
        intent: choice.intent,
        seen,
        move: choice.move,
        effects: judgement.effects,
        verdict: judgement.verdict,
        detail: judgement.verdict === "refuse" || judgement.verdict === "ask" ? (judgement.because[0] ?? null) : null,
        target: targetOf(choice.move, observation),
      },
      uuidv7(),
    );
    if (proposed === null) {
      return false;
    }
    this.#publish(turn, proposed.task, proposed.move, picture);
    if (judgement.verdict === "refuse") {
      if (driving.work.brief !== null) {
        turn.failures += 1;
        return turn.failures < this.#limits.failuresInARow || this.#alone(driving, turn, proposed.move.detail ?? "VENOM will not make that move.", endBriefs.held);
      }
      return this.#listen(driving, turn, refusedMoveWords(proposed.move.detail ?? "VENOM will not make that move."));
    }
    if (judgement.verdict === "ask") {
      await this.#tell(proposed.task, "question", moveQuestionWords(proposed.move, judgement.because, turn.target.name), proposed.move.id);
      if (!(await this.#approved(driving, turn, proposed.move.id))) {
        return false;
      }
      if (typeof flagged === "number" && judged.verdict === "go") {
        turn.allowed.add(flagged);
      }
    }
    const answer = await this.#command(driving, turn, { kind: "move", task_id: driving.taskId, move_id: proposed.move.id, move: choice.move, confirmed: judgement.verdict === "ask" }, moveMs(choice.move) + observeMs);
    const outcome: MoveOutcome = answer.kind === "report" ? finishedAs[answer.outcome] : "failed";
    turn.ready = answer.kind === "report" && outcome === "done" && answer.observation !== null ? { observation: answer.observation, at: Date.now() } : null;
    const key = outcome === "done" ? clickedKey(choice.move, observation) : null;
    driving.clicked = key === null ? null : { key, move: proposed.move.id };
    driving.made = outcome === "done" ? made : null;
    driving.backFrom = outcome === "done" ? null : driving.backFrom;
    turn.last = choice.move.name;
    const detail = answer.kind === "report" || answer.kind === "lost" ? answer.detail : "The computer sent the wrong kind of answer.";
    const finished = await goals.finish(driving.accountId, proposed.move.id, outcome, detail, uuidv7());
    if (finished === null) {
      return false;
    }
    this.#publish(turn, finished.task, finished.move, null);
    if (outcome === "stopped") {
      return false;
    }
    if (outcome === "refused" && choice.move.name === "secret" && detail === unsealedWords) {
      await this.#end(driving, turn, "cancelled", unsealedGoalWords(finished.task), endBriefs.unsealed);
      return false;
    }
    if (answer.kind === "lost" && this.#offline(turn)) {
      return this.#reconnect(driving, turn);
    }
    turn.flopped = outcome !== "done";
    turn.failures = outcome === "done" ? 0 : turn.failures + 1;
    if (turn.failures >= this.#limits.failuresInARow) {
      await this.#end(driving, turn, "failed", goalFailedWords(finished.task, `${this.#limits.failuresInARow} moves in a row did not work.`), endBriefs.failing, driving.work.brief === null ? undefined : movesFailedWords(this.#limits.failuresInARow, choice.intent, detail));
      return false;
    }
    return true;
  }

  async #noteFetched(driving: Driving, turn: Turn, observation: Observation): Promise<void> {
    const { clicked } = driving;
    driving.clicked = null;
    const { downloads } = observation;
    if (clicked === null || downloads === null || downloads.started === 0) {
      return;
    }
    driving.fetched.add(clicked.key);
    const noted = await this.#options.goals.note(driving.accountId, clicked.move, fetchedWords(downloads.going > 0 ? [] : downloads.finished));
    if (noted !== null) {
      this.#publish(turn, noted.task, noted.move, null);
    }
  }

  async #fetchedDone(driving: Driving, turn: Turn, observation: Observation, picture: Thumbnail | null, seen: string, choice: MakeMove, words: string, files: readonly string[]): Promise<boolean> {
    const proposed = await this.#options.goals.propose(
      driving.accountId,
      driving.taskId,
      { intent: choice.intent, seen, move: choice.move, effects: [], verdict: "refuse", detail: words, target: targetOf(choice.move, observation) },
      uuidv7(),
    );
    if (proposed === null) {
      return false;
    }
    this.#publish(turn, proposed.task, proposed.move, picture);
    const answer = fetchedDoneAnswer(files);
    await this.#end(driving, turn, "completed", goalDoneWords(proposed.task, answer), fetchedBrief(files), `Done. ${doneAnswer(proposed.task, answer)}`);
    return false;
  }

  async #circling(driving: Driving, move: ScreenMove, observation: Observation): Promise<string | null> {
    if (move.name !== "scroll" && move.name !== "click" && move.name !== "type") {
      return null;
    }
    const past = await this.#options.goals.history(driving.accountId, driving.taskId);
    return scrollsBack(move, past) ? rereadWords : clicksAround(move, observation, past) ? circleWords : worksSameBox(move, observation, past) ? sameBoxWords : null;
  }

  async #heldBack(driving: Driving, turn: Turn, observation: Observation, picture: Thumbnail | null, seen: string, choice: MakeMove, words: string, circling: boolean): Promise<boolean> {
    const proposed = await this.#options.goals.propose(
      driving.accountId,
      driving.taskId,
      { intent: choice.intent, seen, move: choice.move, effects: [], verdict: "refuse", detail: words, target: targetOf(choice.move, observation) },
      uuidv7(),
    );
    if (proposed === null) {
      return false;
    }
    this.#publish(turn, proposed.task, proposed.move, picture);
    turn.replay = [];
    turn.failures += 1;
    if (turn.failures < this.#limits.failuresInARow) {
      return true;
    }
    if (circling) {
      return this.#offer(driving, turn, "struggling", null);
    }
    await this.#end(driving, turn, "failed", goalFailedWords(proposed.task, words), endBriefs.held);
    return false;
  }

  async #approved(driving: Driving, turn: Turn, moveId: string): Promise<boolean> {
    const { goals } = this.#options;
    for (;;) {
      const move = await goals.move(driving.accountId, moveId);
      if (move === null || move.status !== "asking") {
        return move?.status === "running";
      }
      if (!(await this.#open(driving, turn))) {
        return false;
      }
      if (!(await this.#pause(driving, turn.deadline - Date.now()))) {
        await this.#end(driving, turn, "failed", timeUpWords(turn.task, Math.round(driving.work.totalMs / 60_000)), endBriefs.time);
        return false;
      }
    }
  }

  async #youFirst(driving: Driving, turn: Turn): Promise<boolean> {
    driving.interrupted = false;
    let stage: PauseStage = "yours";
    try {
      for (;;) {
        driving.pause = stage;
        const heard = await this.#ask(driving, turn, pauseQuestion(stage), stage === "held" ? null : stage === "yours" ? this.#limits.quietMs : this.#limits.countdownMs, stage !== "held");
        if (heard === false) {
          return false;
        }
        if (heard === null) {
          if (stage === "yours" || driving.interrupted) {
            stage = driving.interrupted ? "yours" : "soon";
            driving.interrupted = false;
            continue;
          }
          return await this.#carryOn(driving, turn, youDoneWords);
        }
        if (same(heard.text, waitChoice)) {
          stage = "held";
          continue;
        }
        if (heard.word === "yes" || same(heard.text, goOnChoice) || same(heard.text, goOnNowChoice)) {
          return await this.#carryOn(driving, turn, null);
        }
        this.#guide(driving, pairedWords(pauseQuestion(stage).question, heard.text));
        return await this.#carryOn(driving, turn, null);
      }
    } finally {
      driving.pause = null;
      driving.interrupted = false;
    }
  }

  async #counted(driving: Driving, turn: Turn, named: string | null): Promise<void> {
    const advisor = named === null ? undefined : turn.advisors.find((known) => known.name.toLowerCase() === named.trim().toLowerCase());
    if (advisor === undefined || turn.asked.has(advisor.name)) {
      return;
    }
    turn.asked.add(advisor.name);
    await this.#options.advisorAsked(driving.accountId, advisor.name).catch(() => false);
    await this.#tell(turn.task, "report", askingAdvisorWords(advisor.name), null);
  }

  async #follow(driving: Driving, turn: Turn, chosen: NextMove): Promise<void> {
    if (chosen.approach !== null && turn.approach !== null && chosen.approach.way !== turn.approach.way) {
      turn.failedWays.push(turn.approach.way);
    }
    turn.approach = chosen.approach ?? turn.approach;
    await this.#counted(driving, turn, chosen.advisor);
    const steps = chosen.steps ?? turn.steps;
    const title = chosen.title !== null && chosen.title !== turn.task.title ? chosen.title : null;
    if (steps.length === 0 && title === null) {
      return;
    }
    const on = steps.length === 0 ? turn.on : chosen.next.kind === "done" ? steps.length + 1 : Math.min(Math.max(chosen.on ?? turn.on, 1), steps.length);
    if (title === null && on === turn.on && steps.length === turn.steps.length && steps.every((words, index) => words === turn.steps[index])) {
      return;
    }
    turn.steps = steps;
    turn.on = on;
    const tracked = await this.#options.goals.track(driving.accountId, driving.taskId, steps.length === 0 ? turn.task.checklist : checklistOf(steps, on), title);
    if (tracked !== null) {
      turn.task = tracked;
      this.#options.publishTask(driving.accountId, uuidv7(), tracked);
    }
  }

  async #alone(driving: Driving, turn: Turn, why: string, brief: string): Promise<false> {
    await this.#end(driving, turn, "failed", goalCannotWords(turn.task, why), brief, why);
    return false;
  }

  async #listen(driving: Driving, turn: Turn, words: string, choices: readonly string[] = []): Promise<boolean> {
    const heard = await this.#ask(driving, turn, { question: words, choices: [...choices], stuck: null, pause: null });
    if (heard === false) {
      return false;
    }
    if (heard === null) {
      return this.#carryOn(driving, turn, youDoneWords);
    }
    this.#guide(driving, pairedWords(words, heard.text));
    return this.#carryOn(driving, turn, null);
  }

  async #offer(driving: Driving, turn: Turn, reason: StuckReason, needs: EngineLevel | null): Promise<boolean> {
    const { power, availableEngines, publishPower } = this.#options;
    if (driving.work.brief !== null) {
      return reason === "big_job" || this.#alone(driving, turn, "none of the ways I tried worked.", endBriefs.failing);
    }
    const [now, available] = await Promise.all([power.status(driving.accountId), availableEngines()]);
    const engine = engines[now.engine];
    const stronger = strongerEngine(now.engine, available, now.balance, needs);
    if (reason === "big_job" && stronger === null) {
      return true;
    }
    const offer = offerWords(reason, engine.name, stronger?.name ?? null);
    const heard = await this.#ask(driving, turn, {
      question: offer.question,
      choices: offer.switching === null ? [offer.keep] : [offer.switching, offer.keep],
      stuck: { reason, engine: faceOf(engine), stronger: stronger === null ? null : faceOf(stronger) },
      pause: null,
    });
    if (heard === false) {
      return false;
    }
    turn.failures = 0;
    const said = heard === null || same(heard.text, offer.keep) ? null : heard;
    const switches = said !== null && (said.word === "yes" || same(said.text, offer.switching));
    if (said !== null && !switches) {
      this.#guide(driving, said.text);
    }
    if (!switches || stronger === null || offer.switched === null) {
      return this.#carryOn(driving, turn, offer.kept);
    }
    try {
      publishPower(driving.accountId, uuidv7(), await power.choose({ id: turn.task.origin_device_id, account_id: driving.accountId }, uuidv7(), stronger.id, await availableEngines()));
    } catch (error) {
      if (!(error instanceof PowerError)) {
        throw error;
      }
      return this.#carryOn(driving, turn, error.message);
    }
    return this.#carryOn(driving, turn, offer.switched);
  }

  async #ask(driving: Driving, turn: Turn, question: GoalQuestion, quietMs: number | null = null, told = true): Promise<Heard | null | false> {
    const { goals } = this.#options;
    if (turn.task.status !== "awaiting_confirmation" && (await goals.hold(driving.accountId, driving.taskId, uuidv7())) === null) {
      return false;
    }
    const held = await goals.ask(driving.accountId, driving.taskId, question);
    if (held === null) {
      return false;
    }
    turn.task = held;
    this.#options.publishTask(driving.accountId, uuidv7(), held);
    driving.heard = null;
    driving.listening = true;
    if (told) {
      await this.#tell(held, "report", question.question, null);
    }
    let alone = false;
    try {
      while (driving.heard === null && !alone) {
        if (!(await this.#open(driving, turn))) {
          return false;
        }
        if (question.pause === "soon" && driving.interrupted) {
          break;
        }
        const left = turn.deadline - Date.now();
        if (question.pause !== "soon") {
          driving.interrupted = false;
        }
        const woken = await this.#pause(driving, quietMs === null ? left : Math.min(left, quietMs));
        if (woken) {
          continue;
        }
        if (Date.now() >= turn.deadline) {
          await this.#end(driving, turn, "failed", timeUpWords(turn.task, Math.round(driving.work.totalMs / 60_000)), endBriefs.time);
          return false;
        }
        alone = quietMs !== null && !driving.interrupted;
      }
    } finally {
      driving.listening = false;
    }
    const heard = heardFrom(driving);
    if (heard?.word === "no") {
      await this.#end(driving, turn, "cancelled", null, endBriefs.stopped, "Cancelled because you said to stop.");
      return false;
    }
    return heard;
  }

  async #carryOn(driving: Driving, turn: Turn, words: string | null): Promise<boolean> {
    const { goals } = this.#options;
    await goals.ask(driving.accountId, driving.taskId, null);
    const resumed = await goals.carryOn(driving.accountId, driving.taskId, uuidv7());
    if (resumed === null) {
      return false;
    }
    turn.task = resumed;
    this.#options.publishTask(driving.accountId, uuidv7(), resumed);
    if (words !== null) {
      await this.#tell(resumed, "report", words, null);
    }
    return true;
  }

  async #reconnect(driving: Driving, turn: Turn): Promise<boolean> {
    const { hub } = this.#options;
    const name = turn.target.name;
    if (!(await this.#hold(driving, turn, "device", lostDeviceWords(name)))) {
      return false;
    }
    while (!hub.canAct(turn.target.id)) {
      if (!(await this.#open(driving, turn))) {
        return false;
      }
      const left = turn.deadline - Date.now();
      if (left <= 0) {
        await this.#end(driving, turn, "failed", goneDeviceWords(turn.task, name), endBriefs.gone);
        return false;
      }
      await this.#pause(driving, Math.min(left, this.#limits.recheckMs));
    }
    return (await this.#open(driving, turn)) && this.#resume(driving, turn, backDeviceWords(name));
  }

  async #unlock(driving: Driving, turn: Turn): Promise<boolean> {
    const name = turn.target.name;
    if (!(await this.#hold(driving, turn, "locked", lockedWords(name)))) {
      return false;
    }
    while (this.#locked.has(turn.target.id)) {
      if (!(await this.#open(driving, turn))) {
        return false;
      }
      const left = turn.deadline - Date.now();
      if (left <= 0) {
        await this.#end(driving, turn, "failed", stillLockedWords(turn.task, name), endBriefs.locked);
        return false;
      }
      await this.#pause(driving, Math.min(left, this.#limits.recheckMs));
    }
    return (await this.#open(driving, turn)) && this.#resume(driving, turn, unlockedWords(name));
  }

  async #guard(driving: Driving, turn: Turn, choice: MakeMove, observation: Observation): Promise<number | "unchecked" | null> {
    if (turn.rules.every((_, index) => turn.allowed.has(index + 1))) {
      return null;
    }
    const move = `${choice.intent}\n${JSON.stringify(choice.move)}`.slice(0, guardLimits.move);
    const reply = await this.#options.brain
      .guard({ request_id: uuidv7(), goal: driving.goal, rules: [...turn.rules], move, window: observation.window, done: guardedDone(turn.history) }, AbortSignal.any([driving.abort.signal, this.#options.closing]))
      .catch(() => null);
    if (reply === null || reply.type === "failed") {
      return "unchecked";
    }
    turn.spent = addUsage(reply.usage, turn.spent);
    return reply.rule !== null && turn.rules[reply.rule - 1] !== undefined && !turn.allowed.has(reply.rule) ? reply.rule : null;
  }

  async #thinkAgain(driving: Driving, turn: Turn, words = lostThinkingWords): Promise<boolean> {
    if (turn.held !== "thinking" && !(await this.#hold(driving, turn, "thinking", words))) {
      return false;
    }
    turn.hiccups += 1;
    if (turn.hiccups === 1) {
      const waited = await this.#stuck(driving, turn, words, null);
      if (waited !== null) {
        return waited;
      }
    }
    const wait = Math.min(this.#limits.retryMs * turn.hiccups, longestThinkingWaitMs);
    if (Date.now() + wait > turn.deadline) {
      await this.#end(driving, turn, "failed", goneThinkingWords(turn.task), endBriefs.thinking);
      return false;
    }
    await this.#pause(driving, wait);
    return !driving.abort.signal.aborted;
  }

  async #hold(driving: Driving, turn: Turn, why: Held, words: string): Promise<boolean> {
    const held = turn.task.status === "awaiting_confirmation" ? turn.task : await this.#options.goals.hold(driving.accountId, driving.taskId, uuidv7());
    if (held === null) {
      return false;
    }
    turn.task = held;
    turn.held = why;
    this.#options.publishTask(driving.accountId, uuidv7(), held);
    await this.#tell(held, "report", words, null);
    return true;
  }

  async #resume(driving: Driving, turn: Turn, words: string): Promise<boolean> {
    const resumed = turn.task.status === "awaiting_confirmation" ? await this.#options.goals.carryOn(driving.accountId, driving.taskId, uuidv7()) : turn.task;
    if (resumed === null) {
      return false;
    }
    turn.task = resumed;
    turn.held = null;
    this.#unblock(driving);
    turn.hiccups = 0;
    turn.failures = 0;
    this.#options.publishTask(driving.accountId, uuidv7(), resumed);
    await this.#tell(resumed, "report", words, null);
    return true;
  }

  async #stuck(driving: Driving, turn: Turn, words: string, only: ReadonlySet<BlockerKind> | null): Promise<boolean | null> {
    const found = await this.#diagnose(driving);
    const kind = found.blocker;
    if (kind === null || kind === "models" || driving.abort.signal.aborted || (only !== null && !only.has(kind))) {
      return null;
    }
    if (turn.held !== "thinking" && !(await this.#hold(driving, turn, "thinking", words))) {
      return false;
    }
    driving.blocked = true;
    driving.carryOn = false;
    this.#wakeAbove(driving);
    this.#options.publishBlocker(driving.accountId, uuidv7(), { kind, task_id: driving.taskId, balance: found.balance });
    const since = Date.now();
    while (!driving.carryOn) {
      if (driving.abort.signal.aborted || this.#options.closing.aborted) {
        return false;
      }
      await this.#pause(driving, this.#limits.totalMs);
    }
    driving.carryOn = false;
    turn.deadline += Date.now() - since;
    turn.hiccups = 0;
    return true;
  }

  #diagnose(driving: Driving): Promise<Diagnosis> {
    return this.#options.brain.doctor(driving.abort.signal).catch((): Diagnosis => ({ blocker: "brain", balance: null }));
  }

  #unblock(driving: Driving): void {
    if (driving.blocked) {
      driving.blocked = false;
      driving.interrupted = false;
      this.#options.publishBlocker(driving.accountId, uuidv7(), null);
    }
  }

  #offline(turn: Turn): boolean {
    return !this.#options.hub.canAct(turn.target.id);
  }

  async #keepGoing(driving: Driving, turn: Turn): Promise<boolean> {
    const more = driving.work.moves;
    if (driving.work.brief !== null) {
      return this.#alone(driving, turn, `it was not finished after ${turn.task.moves} moves.`, endBriefs.moves);
    }
    const carry = await this.#listen(driving, turn, keepGoingWords(turn.task, turn.task.moves, more));
    if (carry) {
      turn.budget = turn.task.moves + more;
      turn.reached = turn.on;
    }
    return carry;
  }

  async #look(driving: Driving, turn: Turn, settles = settleLooks, kept: Kept = { reading: null, ran: null, changed: null }): Promise<Looked> {
    const ready = turn.ready;
    turn.ready = null;
    const fresh = ready !== null && Date.now() - ready.at <= readyMs;
    const held = ready === null || fresh ? kept : keptOf(ready.observation, kept);
    const answer: Answer = fresh ? { kind: "observation", observation: ready.observation } : await this.#command(driving, turn, { kind: "observe", task_id: driving.taskId }, observeMs);
    switch (answer.kind) {
      case "observation": {
        const observation = { ...answer.observation, ...keptOf(answer.observation, held) };
        const { guess } = turn;
        const prepared = guess?.next?.next.kind === "move" && carriedOver(guess.next, guess.observation, observation) !== null;
        if (observation.calm || settles === 0 || prepared || driving.abort.signal.aborted) {
          return { kind: "seen", observation };
        }
        await this.#guess(driving, turn, observation);
        return this.#look(driving, turn, settles - 1, keptOf(observation, held));
      }
      case "report":
        return { kind: "unseen", outcome: answer.outcome, detail: answer.detail };
      case "lost":
        return { kind: "unseen", outcome: "failed", detail: answer.detail };
      case "spot":
        return { kind: "unseen", outcome: "failed", detail: "The computer sent the wrong kind of answer." };
    }
  }

  async #spot(driving: Driving, turn: Turn, point: ScreenPoint): Promise<ScreenSpot | null> {
    const answer = await this.#command(driving, turn, { kind: "spot", task_id: driving.taskId, point }, spotMs);
    return answer.kind === "spot" ? answer.spot : null;
  }

  #command(driving: Driving, turn: Turn, body: Exclude<CommandBody, { kind: "run_step" | "stop" }>, timeMs: number): Promise<Answer> {
    const { signer, hub } = this.#options;
    const deviceId = turn.target.id;
    const offline: Answer = { kind: "lost", detail: `${turn.target.name} is not connected.` };
    if (!hub.canAct(deviceId)) {
      return Promise.resolve(offline);
    }
    const { commandId, frame } = signer.issue({ id: deviceId, account_id: driving.accountId }, body);
    return new Promise<Answer>((resolve) => {
      const timer = setTimeout(() => settle({ kind: "lost", detail: `${turn.target.name} did not answer in time.` }), timeMs + this.#limits.graceMs);
      const settle = (answer: Answer) => {
        clearTimeout(timer);
        this.#awaiting.delete(commandId);
        resolve(answer);
      };
      this.#awaiting.set(commandId, { deviceId, settle });
      if (hub.sendCommand(deviceId, frame) === 0) {
        settle(offline);
      }
    });
  }

  #settle(device: DeviceRef, commandId: string, answer: Answer): boolean {
    const awaiting = this.#awaiting.get(commandId);
    if (awaiting === undefined || awaiting.deviceId !== device.id) {
      return false;
    }
    awaiting.settle(answer);
    return true;
  }

  async #admit(driving: Driving, turn: Turn): Promise<EngineId | null> {
    const { power, availableEngines } = this.#options;
    try {
      return await power.admit(driving.accountId, await availableEngines());
    } catch (error) {
      if (!(error instanceof PowerError)) {
        throw error;
      }
      await this.#end(driving, turn, "failed", goalPowerWords(turn.task, error.message), endBriefs.power, error.message);
      return null;
    }
  }

  async #order(driving: Driving, engine: EngineId): Promise<readonly string[]> {
    const known = driving.orders.get(engine);
    if (known !== undefined) {
      return known;
    }
    const order = await this.#options.power.scores(driving.accountId, engine).then(
      (scores) => scores.models.map(({ model }) => model),
      () => engines[engine].models,
    );
    driving.orders.set(engine, order);
    return order;
  }

  async #charge(turn: Turn, requestId: string, engine: EngineId, model: string | null, usage: TokenUsage): Promise<void> {
    const { power, log, publishPower } = this.#options;
    const total = addUsage(usage, turn.spent);
    turn.spent = nothingUsed;
    if (model === null && total.cost_micro_usd === 0 && total.input_tokens === 0) {
      return;
    }
    try {
      const status = await power.charge({ device: { id: turn.task.origin_device_id, account_id: turn.task.account_id }, requestId, engine, model, usage: total, taskId: turn.task.id });
      publishPower(turn.task.account_id, uuidv7(), status);
    } catch (error) {
      log.error({ err: error, engine }, "could not record the power this move used");
    }
  }

  async #stumbled(driving: Driving, turn: Turn): Promise<boolean> {
    turn.failures += 1;
    if (turn.failures >= this.#limits.failuresInARow) {
      return this.#offer(driving, turn, "struggling", null);
    }
    return this.#pause(driving, this.#limits.retryMs).then(() => !driving.abort.signal.aborted);
  }

  async #failed(driving: Driving, turn: Turn, detail: string): Promise<boolean> {
    turn.failures += 1;
    if (turn.failures >= this.#limits.failuresInARow) {
      await this.#end(driving, turn, "failed", goalFailedWords(turn.task, detail), endBriefs.failing, detail);
      return false;
    }
    return this.#pause(driving, this.#limits.retryMs).then(() => !driving.abort.signal.aborted);
  }

  async #open(driving: Driving, turn: Turn): Promise<boolean> {
    if (driving.abort.signal.aborted || this.#options.closing.aborted) {
      return false;
    }
    const task = await this.#options.goals.state(driving.accountId, driving.taskId);
    if (task === null || (task.status !== "running" && task.status !== "awaiting_confirmation")) {
      return false;
    }
    turn.task = task;
    return !makesRoom(driving, task) || this.#stepAside(driving, turn);
  }

  #front(targetId: string): Driving | null {
    return [...this.#driving.values()].findLast((driving) => driving.targetId === targetId && driving.above === null && !driving.abort.signal.aborted) ?? null;
  }

  #putOnTop(driving: Driving): void {
    const below = this.#front(driving.targetId);
    if (below === null) {
      return;
    }
    driving.below = below;
    below.above = driving;
    if (!below.direct) {
      below.thinking?.abort();
      below.leave();
    }
    this.#wake(below);
  }

  #takeOut({ below, above }: Driving): void {
    if (above !== null) {
      above.below = below;
      this.#wake(above);
    }
    if (below !== null) {
      below.above = above;
      this.#wake(below);
    }
  }

  #wakeAbove({ above }: Driving): void {
    if (above !== null) {
      this.#wake(above);
    }
  }

  async #room(driving: Driving): Promise<void> {
    while (driving.below !== null && !driving.below.parked && !driving.below.blocked && !driving.abort.signal.aborted && !this.#options.closing.aborted) {
      await this.#pause(driving, this.#limits.totalMs);
    }
  }

  #unlessHeld(driving: Driving, turn: Turn, rest: Promise<NextMove | null>): Promise<NextMove | null> {
    if (makesRoom(driving, turn.task)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      driving.leave = () => resolve(null);
      void rest.then(resolve);
    });
  }

  async #stepAside(driving: Driving, turn: Turn): Promise<boolean> {
    const { goals } = this.#options;
    const since = Date.now();
    const working = turn.task.status === "running";
    if (turn.guess !== null) {
      void this.#rest(turn, turn.guess);
    }
    turn.guess = null;
    turn.sure = [];
    turn.finish = null;
    turn.ready = null;
    turn.start = null;
    driving.made = null;
    driving.clicked = null;
    if (working) {
      const held = await goals.hold(driving.accountId, driving.taskId, uuidv7());
      if (held === null) {
        return false;
      }
      turn.task = held;
      this.#options.publishTask(driving.accountId, uuidv7(), held);
    }
    driving.parked = true;
    this.#wakeAbove(driving);
    while (driving.above !== null) {
      if (driving.abort.signal.aborted || this.#options.closing.aborted) {
        return false;
      }
      driving.backFrom = driving.above.goal;
      await this.#pause(driving, this.#limits.totalMs);
    }
    driving.parked = false;
    driving.woken = !working;
    driving.interrupted = false;
    driving.glances = 0;
    turn.deadline += Date.now() - since;
    if (driving.abort.signal.aborted || this.#options.closing.aborted) {
      return false;
    }
    const back = working ? await goals.carryOn(driving.accountId, driving.taskId, uuidv7()) : await goals.state(driving.accountId, driving.taskId);
    if (back === null || (back.status !== "running" && back.status !== "awaiting_confirmation")) {
      return false;
    }
    turn.task = back;
    this.#options.publishTask(driving.accountId, uuidv7(), back);
    const asked = working || back.status === "running" || turn.held !== null ? null : (back.asking?.question ?? stillAskingWords);
    await this.#tell(back, "report", backToWords(back, asked), null);
    return true;
  }

  async #progress(driving: Driving): Promise<WorkingJob | null> {
    const { goals } = this.#options;
    const [task, moves] = await Promise.all([goals.state(driving.accountId, driving.taskId), goals.list(driving.accountId, driving.taskId)]);
    if (task === null || (task.status !== "running" && task.status !== "awaiting_confirmation")) {
      return null;
    }
    const now = moves?.findLast((move) => move.status === "running" || move.status === "asking") ?? null;
    return {
      goal: task.request_text,
      title: task.title,
      held: driving.above !== null,
      question: task.asking?.question ?? (now?.status === "asking" ? stillAskingWords : null),
      checklist: task.checklist,
      did: (moves ?? []).filter((move) => move.status === "done").map((move) => move.intent).slice(-workingLimits.did),
      doing: now?.intent ?? null,
      moves: task.moves,
      minutes: Math.min(workingLimits.minutes, Math.max(0, Math.floor((Date.now() - Date.parse(task.created_at)) / 60_000))),
    };
  }

  async #end(driving: Driving, turn: Turn, status: "completed" | "failed" | "cancelled", words: string | null, brief: string | null, result: string = words ?? ""): Promise<void> {
    const ended = await this.#options.goals.end(driving.accountId, driving.taskId, status, result.length > 0 ? result : status, uuidv7(), brief);
    await this.#options.goals.learn(driving.accountId, driving.taskId, turn.approach?.way ?? null, status === "completed" ? turn.failedWays : [...turn.failedWays, ...(turn.approach === null ? [] : [turn.approach.way])]).catch(() => false);
    if (ended === null) {
      return;
    }
    turn.task = ended;
    this.#options.publishTask(driving.accountId, uuidv7(), ended);
    if (words !== null) {
      await this.#tell(ended, "report", words, null);
    }
    if (status === "completed") {
      await this.#options.finished(ended);
    }
  }

  async #byHeart(driving: Driving, turn: Turn): Promise<void> {
    const counted = await this.#options.goals.byHeart(driving.accountId, driving.taskId).catch(() => null);
    if (counted !== null) {
      turn.task = counted;
      this.#options.publishTask(driving.accountId, uuidv7(), counted);
    }
  }

  #pause(driving: Driving, ms: number): Promise<boolean> {
    if (driving.abort.signal.aborted || this.#options.closing.aborted) {
      return Promise.resolve(true);
    }
    if (ms <= 0) {
      return Promise.resolve(false);
    }
    if (driving.woken) {
      driving.woken = false;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => done(false), ms);
      const done = (woken: boolean) => {
        clearTimeout(timer);
        if (driving.wake === wake) {
          driving.wake = null;
        }
        resolve(woken);
      };
      const wake = () => done(true);
      driving.wake = wake;
    });
  }

  #guide(driving: Driving, text: string): void {
    driving.guidance.push(text);
    driving.guidance.splice(0, Math.max(0, driving.guidance.length - screenLimits.guidance));
  }

  #wake(driving: Driving): void {
    if (driving.wake === null) {
      driving.woken = true;
      return;
    }
    driving.wake();
  }

  #publish(turn: Turn, task: Task, move: TaskMove, picture: Thumbnail | null): void {
    turn.task = task;
    const requestId = uuidv7();
    this.#options.publishTask(task.account_id, requestId, task);
    this.#options.publishMove(task.account_id, requestId, move, picture);
  }

  async #tell(task: Task, kind: SaidKind, text: string, moveId: string | null): Promise<void> {
    try {
      await this.#options.tell(task, kind, text, moveId);
    } catch (error) {
      this.#options.log.error({ err: error, task_id: task.id }, "could not tell the chat about this goal");
    }
  }

  async #crashed(driving: Driving, error: unknown, requestId: string): Promise<void> {
    this.#options.log.error({ err: error, task_id: driving.taskId }, "the goal loop failed");
    const ended = await this.#options.goals.end(driving.accountId, driving.taskId, "failed", "VENOM hit a problem and stopped working on this goal.", requestId).catch(() => null);
    if (ended !== null) {
      this.#options.publishTask(driving.accountId, uuidv7(), ended);
      await this.#tell(ended, "report", goalFailedWords(ended, "VENOM hit a problem."), null);
    }
  }

  #shutdown(): void {
    for (const driving of this.#driving.values()) {
      driving.abort.abort();
      this.#wake(driving);
    }
    for (const awaiting of [...this.#awaiting.values()]) {
      awaiting.settle({ kind: "lost", detail: "VENOM's gateway stopped before the computer answered." });
    }
  }
}
