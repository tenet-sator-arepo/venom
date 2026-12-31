import {
  Observation,
  RemoteSpot,
  safetyLimits,
  screenLimits,
  ScreenSpot,
  nothingChanged,
  pictureChanged,
  type CommandFrame,
  type CommandOutput,
  type CommandReport,
  type DeviceAction,
  type FileReading,
  type MoveCommand,
  type ObservationReport,
  type ObserveCommand,
  type RemoteCommand,
  type OpenWindow,
  type RunStepCommand,
  type ScreenDownloads,
  type ScreenMove,
  type ScreenPoint,
  type SavedPlace,
  type ScreenSecret,
  unsealedWords,
  type SpotCommand,
  type SpotReport,
  type StepOutputChunk,
} from "@venom/contracts";
import { CommandGuard, refusalWords, refusesMove, refusesUnconfirmed, unconfirmedScriptWords, type Seen } from "@venom/safety/device";
import { readdir } from "node:fs/promises";
import { runCommand, type CommandRunner } from "./commands.ts";
import { homePlaces, readNamed, type FileRead } from "./files.ts";
import { pageAddress } from "./page-text.ts";
import { notePath, type PathNote } from "./typed-path.ts";
import type { Vision } from "../shared/bridge.ts";
import type { HandMove, HandRequest, HandResult, SendOptions } from "./hand-helper.ts";
import type { SealRequest } from "./sealer.ts";
import type { DeviceTrust } from "./session-manager.ts";

export interface HandWorker {
  send(request: HandRequest, options?: SendOptions): Promise<HandResult>;
}

export interface HandsWatch {
  started(taskId: string, moving: boolean): void;
  finished(taskId: string, moving: boolean): void;
}

export interface HandsOptions {
  readonly trust: () => DeviceTrust | null;
  readonly report: (report: CommandReport) => Promise<unknown>;
  readonly output?: (chunk: StepOutputChunk) => Promise<unknown>;
  readonly observed?: (report: ObservationReport) => Promise<unknown>;
  readonly spotted?: (report: SpotReport) => Promise<unknown>;
  readonly ownWindows?: () => readonly number[];
  readonly stepAside?: (aside: boolean) => void;
  readonly saw?: (vision: Vision) => unknown;
  readonly lookAfterMoves?: boolean;
  readonly notePath?: (text: string, enter: boolean) => Promise<PathNote | null>;
  readonly refused?: (reason: string) => void;
  readonly worker?: HandWorker | null;
  readonly flushMs?: number;
  readonly watch?: HandsWatch;
  readonly downloading?: () => Promise<boolean>;
  readonly downloadCheckMs?: number;
  readonly downloads?: () => Promise<readonly string[] | null>;
  readonly readFile?: (file: string) => Promise<FileRead>;
  readonly readPage?: (address: string, signal: AbortSignal) => Promise<FileRead>;
  readonly runCommand?: CommandRunner;
  readonly askSecret?: (request: Omit<SealRequest, "device">, signal: AbortSignal) => Promise<string | null>;
  readonly places?: () => Promise<readonly SavedPlace[]>;
  readonly stirred?: (taskId: string) => void;
  readonly eyesEveryMs?: number;
}

const partialEndings = [".crdownload", ".part", ".partial", ".tmp"];

function partial(name: string): boolean {
  return partialEndings.some((ending) => name.toLowerCase().endsWith(ending));
}

export async function downloadNames(folder: string): Promise<string[] | null> {
  try {
    return await readdir(folder);
  } catch {
    return null;
  }
}

export async function downloadsBusy(folder: string): Promise<boolean> {
  return ((await downloadNames(folder)) ?? []).some(partial);
}

const glimpseLines = 60;
const glimpseWidth = 90;

export function glimpse(text: string): string[] {
  const lines = text.split("\n").map((line) => line.replace(/\s+/gu, " ").trim()).filter((line) => line.length > 2);
  return lines.slice(0, glimpseLines).map((line) => line.slice(0, glimpseWidth));
}

const titleShown = 120;

function shown(title: string): string {
  const flat = title.replace(/\s+/g, " ").trim();
  return flat.length > titleShown ? `${flat.slice(0, titleShown - 3)}...` : flat;
}

function placeOf(seen: Pick<Observation, "app" | "window">): string {
  const title = shown(seen.window);
  return title === "" ? seen.app : title;
}

function windowNamed(app: string, title: string): string {
  return title === "" && app === "" ? "the desktop" : `${app} "${shown(title)}"`.trim();
}

function counted(open: readonly OpenWindow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const window of open) {
    counts.set(window.app, (counts.get(window.app) ?? 0) + 1);
  }
  return counts;
}

function windowsWord(count: number): string {
  return count === 1 ? "window" : "windows";
}

export function changesSince(before: Observation, after: Observation, redrawn = false): string[] {
  const lines: string[] = [];
  if (after.app !== before.app) {
    lines.push(`The window in front is now ${windowNamed(after.app, after.window)}; before it was ${windowNamed(before.app, before.window)}.`);
  } else if (after.window !== before.window) {
    lines.push(`The window in front now reads "${shown(after.window)}".`);
  }
  const was = counted(before.open);
  const now = counted(after.open);
  for (const [app, count] of now) {
    const more = count - (was.get(app) ?? 0);
    if (more > 0) {
      lines.push(`${more === 1 ? "A new" : `${more} new`} ${app} ${windowsWord(more)} opened.`);
    }
  }
  for (const [app, count] of was) {
    const fewer = count - (now.get(app) ?? 0);
    if (fewer > 0) {
      lines.push(`${fewer === 1 ? "A" : fewer} ${app} ${windowsWord(fewer)} closed.`);
    }
  }
  const files = (after.downloads?.finished ?? []).filter((name) => !(before.downloads?.finished ?? []).includes(name));
  if ((after.downloads?.started ?? 0) > 0 && files.length === 0) {
    lines.push("A download started.");
  }
  lines.push(...files.map((name) => `New file in Downloads: "${shown(name)}".`));
  if (lines.length === 0) {
    const same = after.focused === before.focused && JSON.stringify(after.marks) === JSON.stringify(before.marks);
    lines.push(same ? (redrawn ? pictureChanged : nothingChanged) : "The same window stayed in front, and what it shows changed.");
  }
  return lines.slice(0, screenLimits.changes).map((line) => line.slice(0, screenLimits.change));
}

export function withBlinks(lines: readonly string[] | null, given: unknown): string[] | null {
  const blinked = Array.isArray(given) ? given.filter((name): name is string => typeof name === "string" && name.trim() !== "") : [];
  if (blinked.length === 0) {
    return lines === null ? null : [...lines];
  }
  const seen = [...new Set(blinked)].map((name) => `A window named "${shown(name)}" opened and closed again before this look.`);
  return [...(lines ?? []).filter((line) => line !== nothingChanged), ...seen].slice(-screenLimits.changes).map((line) => line.slice(0, screenLimits.change));
}

export interface WindowNumbers {
  next: number;
  readonly byHandle: Map<number, number>;
  shown: ReadonlyMap<number, number>;
}

export function numberWindows(handles: readonly number[], numbers: WindowNumbers): number[] {
  if (numbers.next + handles.length > screenLimits.windowNumber + 1) {
    numbers.byHandle.clear();
    numbers.next = 1;
  }
  const assigned = handles.map((handle) => {
    const number = numbers.byHandle.get(handle) ?? numbers.next;
    if (number === numbers.next) {
      numbers.next += 1;
    }
    numbers.byHandle.set(handle, number);
    return number;
  });
  numbers.shown = new Map(handles.map((handle, index) => [assigned[index] ?? 0, handle]));
  return assigned;
}

function handlesOf(value: unknown): number[] | null {
  return Array.isArray(value) && value.every((handle): handle is number => typeof handle === "number") ? value : null;
}

interface Fetched {
  readonly base: ReadonlySet<string>;
  before: ReadonlySet<string> | null;
}

function startedSince(now: readonly string[], before: ReadonlySet<string>): number {
  const present = new Set(now);
  const added = now.filter((name) => !before.has(name)).length;
  const moved = [...before].filter((name) => partial(name) && !present.has(name)).length;
  return Math.max(0, added - moved);
}

function fetchedSince(now: readonly string[], { base, before }: Fetched): ScreenDownloads {
  const limit = screenLimits.downloads;
  const fresh = now.filter((name) => !base.has(name));
  const started = before === null ? 0 : startedSince(now, before);
  return {
    started: Math.min(started, limit),
    going: Math.min(fresh.filter(partial).length, limit),
    finished: fresh
      .filter((name) => !partial(name))
      .sort()
      .slice(0, limit)
      .map((name) => name.slice(0, screenLimits.fileName)),
  };
}

interface Running {
  readonly commandId: string;
  readonly taskId: string;
  readonly abort: AbortController;
}

type Finished = Omit<CommandReport, "command_id">;

type LoopCommand = ObserveCommand | SpotCommand | MoveCommand;

type Sent =
  | { readonly kind: "finished"; readonly finished: Finished }
  | { readonly kind: "observed"; readonly observation: Observation }
  | { readonly kind: "spotted"; readonly spot: ScreenSpot | null };

interface ReadSpot {
  readonly point: ScreenPoint;
  readonly spot: ScreenSpot | null;
}

export const scriptSeconds = 300;

const detailLimit = 300;
const rememberedTasks = 50;
const noHands = "This computer has no working hands right now, so this step could not run.";
const noWindow = "I do not know which window to click in, because no earlier step of this task opened or used one. Nothing was clicked.";
const lookFirst = "VENOM must look at the screen again before this move, so it did nothing.";
const unreadLook = "The hands sent back a look VENOM could not read.";
const cannotSend = "This computer could not send back what it saw.";
const observeMs = 60_000;
const settledMs = 450;
const spotMs = 15_000;
const remoteMs = 10_000;
const noSeen: Seen = { marks: [], focused: null };
const noSealWords = "This computer cannot show the sealed card, so VENOM did not fill it in.";
const sealedFillWords = "Filled in the secret you sealed.";

type Looked = Seen & { readonly place: string };

function caretOf(result: HandResult): RemoteSpot | null {
  const parsed = RemoteSpot.safeParse(result.data["caret"]);
  return parsed.success ? parsed.data : null;
}

function eyesOf(result: HandResult): { readonly awake: boolean; readonly moves: number; readonly still: number } | null {
  const { awake, moves, still } = result.data;
  return result.ok && typeof awake === "boolean" && typeof moves === "number" && typeof still === "number" ? { awake, moves, still } : null;
}

function nudged(share: number): number {
  return Math.min(1, Math.max(-1, share));
}

function failure(detail: string): Sent {
  return { kind: "finished", finished: { outcome: "failed", detail, output: null } };
}

function madeMove(sent: Sent): sent is Extract<Sent, { kind: "finished" }> {
  return sent.kind === "finished" && sent.finished.outcome === "done";
}

function finished(outcome: CommandReport["outcome"], detail: string): Sent {
  return { kind: "finished", finished: { outcome, detail, output: null } };
}

function handMove(move: Exclude<ScreenMove, { name: "open" | "pause" | "read" | "run" | "secret" }>): HandMove {
  switch (move.name) {
    case "click":
      return { kind: "click", mark: move.mark, point: move.point, double: move.double };
    case "type":
      return { kind: "type", text: move.text, mark: move.mark, enter: move.enter };
    case "key":
      return { kind: "key", key: move.key };
    case "scroll":
      return { kind: "scroll", direction: move.direction, steps: move.steps, mark: move.mark };
    case "shortcut":
      return { kind: "shortcut", keys: move.keys, times: move.times };
    case "draw":
      return { kind: "draw", path: move.path, button: move.button, hold: move.hold };
  }
}

function moveTimeMs(move: ScreenMove): number {
  switch (move.name) {
    case "type":
      return 25_000 + move.text.length * 100;
    case "open":
      return 40_000;
    case "pause":
      return move.seconds * 1000;
    case "read":
    case "run":
    case "click":
    case "key":
    case "scroll":
    case "shortcut":
    case "draw":
    case "secret":
      return 25_000;
  }
}

function pause(seconds: number, signal: AbortSignal): Promise<Sent> {
  const started = Date.now();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve(finished("done", `Waited ${seconds} seconds.`));
    }, seconds * 1000);
    const stop = () => {
      clearTimeout(timer);
      resolve(finished("stopped", `Stopped after ${Math.floor((Date.now() - started) / 1000)} of ${seconds} seconds.`));
    };
    signal.addEventListener("abort", stop, { once: true });
  });
}

function idleWords(files: readonly string[]): string {
  return files.length === 0
    ? "No download was running, so there was nothing to wait for."
    : `No download is running: ${files.map((name) => `"${name}"`).join(", ")} already finished in the Downloads folder, so that download is done.`;
}

async function awaitDownload(seconds: number, signal: AbortSignal, downloading: () => Promise<boolean>, checkMs: number, files: readonly string[]): Promise<Sent> {
  const started = Date.now();
  const deadline = started + seconds * 1000;
  const waited = () => Math.round((Date.now() - started) / 1000);
  if (!(await downloading())) {
    return finished("done", idleWords(files));
  }
  while (Date.now() < deadline) {
    const rested = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", stop);
        resolve(true);
      }, Math.min(checkMs, Math.max(0, deadline - Date.now())));
      const stop = () => {
        clearTimeout(timer);
        resolve(false);
      };
      signal.addEventListener("abort", stop, { once: true });
    });
    if (!rested) {
      return finished("stopped", `Stopped after ${waited()} of ${seconds} seconds while the download was still going.`);
    }
    if (!(await downloading())) {
      return finished("done", `The download finished after ${waited()} seconds.`);
    }
  }
  return finished("done", `Waited ${seconds} seconds; the download is still going.`);
}

function clip(text: string, limit: number): string {
  const clean = text.trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 3)}...`;
}

function lastOf(text: string, limit: number): string {
  return text.length <= limit ? text : text.slice(text.length - limit);
}

function timeLimitMs(action: DeviceAction): number {
  switch (action.name) {
    case "wait":
      return action.seconds * 1000;
    case "open_app":
      return 40_000;
    case "type_text":
      return 25_000 + action.text.length * 100;
    case "click":
    case "take_screenshot":
      return 25_000;
    case "run_script":
      return (scriptSeconds + 20) * 1000;
  }
}

class OutputPump {
  readonly #send: ((chunk: StepOutputChunk) => Promise<unknown>) | undefined;
  readonly #commandId: string;
  readonly #flushMs: number;
  #waiting = "";
  #seen = "";
  #sequence = 0;
  #timer: NodeJS.Timeout | undefined;
  #chain: Promise<unknown> = Promise.resolve();

  constructor(commandId: string, send: ((chunk: StepOutputChunk) => Promise<unknown>) | undefined, flushMs: number) {
    this.#commandId = commandId;
    this.#send = send;
    this.#flushMs = flushMs;
  }

  push(text: string): void {
    if (text.length === 0) {
      return;
    }
    const line = text.endsWith("\n") ? text : `${text}\n`;
    this.#seen = lastOf(this.#seen + line, safetyLimits.stepOutput);
    if (this.#send === undefined) {
      return;
    }
    this.#waiting += line;
    if (this.#waiting.length >= safetyLimits.outputChunk) {
      this.#flush();
    } else {
      this.#timer ??= setTimeout(() => this.#flush(), this.#flushMs);
    }
  }

  seen(): string | null {
    const text = this.#seen.trimEnd();
    return text.length === 0 ? null : text;
  }

  async close(): Promise<void> {
    this.#flush();
    await this.#chain;
  }

  #flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const send = this.#send;
    while (send !== undefined && this.#waiting.length > 0 && this.#sequence < safetyLimits.outputChunks) {
      const text = this.#waiting.slice(0, safetyLimits.outputChunk);
      this.#waiting = this.#waiting.slice(text.length);
      const chunk = { command_id: this.#commandId, sequence: this.#sequence++, text };
      this.#chain = this.#chain.then(() => send(chunk)).catch(() => undefined);
    }
    this.#waiting = "";
  }
}

export class Hands {
  readonly #options: HandsOptions;
  readonly #running = new Map<string, Running>();
  readonly #windows = new Map<string, number>();
  readonly #looks = new Map<string, Looked>();
  readonly #spots = new Map<string, ReadSpot>();
  readonly #fetched = new Map<string, Fetched>();
  readonly #lastLook = new Map<string, Observation>();
  readonly #movedFrom = new Map<string, Observation>();
  readonly #redrawn = new Set<string>();
  readonly #numbers = new Map<string, WindowNumbers>();
  readonly #readings = new Map<string, FileReading>();
  readonly #ran = new Map<string, CommandOutput>();
  #looked: string | null = null;
  #worked: string | null = null;
  #remoting: Promise<void> = Promise.resolve();
  #gliding: { dx: number; dy: number } | null = null;
  #caret: RemoteSpot | null = null;
  #caretTurn = 0;
  #guard: { readonly key: string; readonly guard: CommandGuard } | null = null;

  constructor(options: HandsOptions) {
    this.#options = options;
  }

  get caret(): RemoteSpot | null {
    return this.#caret;
  }

  get busy(): boolean {
    return this.#running.size > 0;
  }

  receive(frame: CommandFrame): void {
    const guard = this.#currentGuard();
    if (guard === null) {
      this.#options.refused?.("This device has no key yet, so it refused a command.");
      return;
    }
    const checked = guard.check(frame.command);
    if (!checked.ok) {
      this.#options.refused?.(refusalWords[checked.refusal]);
      if (checked.commandId !== null) {
        this.#send({ command_id: checked.commandId, outcome: "refused", detail: refusalWords[checked.refusal], output: null });
      }
      return;
    }
    const { command_id, body } = checked.payload;
    if (body.kind === "stop") {
      if (body.task_id === null) {
        this.haltAll();
      } else {
        this.haltTask(body.task_id);
      }
      return;
    }
    if (body.kind === "remote") {
      this.#remote(body);
      return;
    }
    if (body.kind !== "run_step") {
      this.#loop(command_id, body);
      return;
    }
    if (refusesUnconfirmed(body)) {
      this.#options.refused?.(unconfirmedScriptWords);
      this.#send({ command_id, outcome: "refused", detail: unconfirmedScriptWords, output: null });
      return;
    }
    this.#run(command_id, body);
  }

  stirred(): void {
    if (this.#looked !== null && this.#running.size === 0) {
      this.#options.stirred?.(this.#looked);
    }
  }

  haltAll(): number {
    return this.#halt(() => true);
  }

  haltTask(taskId: string): number {
    return this.#halt((running) => running.taskId === taskId);
  }

  #halt(matches: (running: Running) => boolean): number {
    const running = [...this.#running.values()].filter(matches);
    for (const { abort } of running) {
      abort.abort();
    }
    return running.length;
  }

  #remote({ action }: RemoteCommand): void {
    const worker = this.#options.worker;
    if (worker === undefined || worker === null) {
      this.#options.refused?.(noHands);
      return;
    }
    if (action.kind === "move") {
      const pending = this.#gliding;
      if (pending !== null) {
        pending.dx += action.dx;
        pending.dy += action.dy;
        return;
      }
      const glide = { dx: action.dx, dy: action.dy };
      this.#gliding = glide;
      this.#forgetCaret();
      this.#queueRemote(() => {
        this.#gliding = null;
        return worker.send({ op: "remote", action: { kind: "move", dx: nudged(glide.dx), dy: nudged(glide.dy) } }, { timeoutMs: remoteMs });
      });
      return;
    }
    if (action.kind !== "type" && action.kind !== "key") {
      this.#forgetCaret();
      this.#queueRemote(() => worker.send({ op: "remote", action }, { timeoutMs: remoteMs }));
      return;
    }
    const timeoutMs = action.kind === "type" ? 25_000 + action.text.length * 100 : remoteMs;
    const turn = this.#caretTurn;
    this.#queueRemote(async () => {
      const result = await worker.send({ op: "remote", action }, { timeoutMs });
      if (turn === this.#caretTurn) {
        this.#caret = caretOf(result);
      }
    });
  }

  #forgetCaret(): void {
    this.#caret = null;
    this.#caretTurn += 1;
  }

  #queueRemote(run: () => Promise<unknown>): void {
    this.#remoting = this.#remoting.then(run).then(
      () => undefined,
      () => undefined,
    );
  }

  #loop(commandId: string, command: LoopCommand): void {
    const abort = new AbortController();
    this.#running.set(commandId, { commandId, taskId: command.task_id, abort });
    const watch = this.#options.watch;
    const moving = command.kind === "move";
    watch?.started(command.task_id, moving);
    const failed = (error: unknown) => failure(clip(error instanceof Error ? error.message : String(error), detailLimit));
    void this.#loopWork(command, abort.signal)
      .then(undefined, failed)
      .then(async (sent) => {
        watch?.finished(command.task_id, moving);
        if (!moving || this.#options.lookAfterMoves !== true || !madeMove(sent) || abort.signal.aborted) {
          return sent;
        }
        watch?.started(command.task_id, false);
        const observation = await (command.move.name === "read" ? this.#sameLook(command.task_id) ?? this.#lookAfter(command.task_id, abort.signal) : this.#lookAfter(command.task_id, abort.signal)).catch(() => null);
        watch?.finished(command.task_id, false);
        return observation === null ? sent : { kind: "finished" as const, finished: { ...sent.finished, observation } };
      })
      .then((sent) => {
        this.#running.delete(commandId);
        this.#deliver(commandId, sent);
      });
  }

  #showScreen(task: string, move: ScreenMove | null): void {
    const last = this.#lastLook.get(task);
    if (last === undefined) {
      return;
    }
    const { picture, width, height, marks } = last;
    const mark = move !== null && "mark" in move && move.mark !== null ? marks[move.mark - 1] : undefined;
    const point = move?.name === "click" ? move.point : move?.name === "draw" ? (move.path[0] ?? null) : null;
    const aim = mark?.box ?? (point === null ? null : { x: point.x, y: point.y, width: 0, height: 0 });
    this.#options.saw?.({ kind: "screen", task, picture, width, height, aim, label: mark === undefined || mark.name.trim() === "" ? null : mark.name });
  }

  #sameLook(task: string): Promise<Observation> | null {
    const last = this.#lastLook.get(task);
    const reading = this.#readings.get(task);
    if (this.#looked !== task || last === undefined || reading === undefined) {
      return null;
    }
    this.#readings.delete(task);
    this.#movedFrom.delete(task);
    return Promise.resolve({ ...last, calm: true, reading, ran: null, changed: null });
  }

  async #cameBack(worker: HandWorker, task: string, signal: AbortSignal): Promise<void> {
    const window = this.#windows.get(task);
    const away = this.#worked !== null && this.#worked !== task;
    this.#worked = task;
    if (away && window !== undefined) {
      await worker.send({ op: "open_app", app: "window", open: null, profile: null, window, task }, { signal, timeoutMs: spotMs }).catch(() => undefined);
    }
  }

  async #lookAfter(task: string, signal: AbortSignal): Promise<Observation | null> {
    const worker = this.#options.worker;
    if (worker === undefined || worker === null) {
      return null;
    }
    const looked = await this.#observe(worker, { kind: "observe", task_id: task }, signal, !this.#lastLook.has(task));
    this.#showScreen(task, null);
    return looked.kind === "observed" && !signal.aborted ? looked.observation : null;
  }

  async #loopWork(command: LoopCommand, signal: AbortSignal): Promise<Sent> {
    const worker = this.#options.worker;
    if (worker === undefined || worker === null) {
      return failure(noHands);
    }
    switch (command.kind) {
      case "observe":
        return this.#observe(worker, command, signal, true).finally(() => this.#showScreen(command.task_id, null));
      case "spot":
        return this.#spot(worker, command, signal);
      case "move":
        return this.#move(worker, command, signal);
    }
  }

  async #observe(worker: HandWorker, { task_id: task }: ObserveCommand, signal: AbortSignal, fresh: boolean): Promise<Sent> {
    await this.#cameBack(worker, task, signal);
    const window = this.#windows.get(task) ?? null;
    const own = this.#options.ownWindows?.() ?? [];
    const behind = window === null ? await this.#ownWindowsInFront(worker, signal) : own;
    const request: HandRequest = behind.length > 0 ? { op: "observe", window, behind, own } : { op: "observe", window, desktop: false, own };
    this.#options.stepAside?.(true);
    const result = await worker.send(request, { signal, timeoutMs: observeMs }).finally(() => this.#options.stepAside?.(false));
    if (result.stopped) {
      return finished("stopped", "Stopped before it finished.");
    }
    if (!result.ok) {
      return failure(clip(result.detail, detailLimit) || unreadLook);
    }
    const seen = Observation.safeParse(this.#numbered(task, result.data["observation"], result.data["opened"]));
    if (!seen.success) {
      return failure(unreadLook);
    }
    this.#remember(task, result);
    this.#looks.delete(task);
    this.#looks.set(task, { marks: seen.data.marks, focused: seen.data.focused, place: placeOf(seen.data) });
    this.#forgetOldest(this.#looks);
    this.#spots.delete(task);
    this.#looked = task;
    const reading = this.#readings.get(task) ?? null;
    this.#readings.delete(task);
    const ran = this.#ran.get(task) ?? null;
    this.#ran.delete(task);
    const looked: Observation = { ...seen.data, downloads: await this.#downloadsOf(task, seen.data.calm), reading, ran };
    const before = this.#movedFrom.get(task);
    if (before !== undefined && result.data["redrawn"] === true) {
      this.#redrawn.add(task);
    }
    const redrawn = this.#redrawn.has(task);
    if (seen.data.calm) {
      this.#redrawn.delete(task);
      this.#movedFrom.delete(task);
    }
    const changed: Observation = { ...looked, changed: withBlinks(before === undefined ? null : changesSince(before, looked, redrawn), result.data["blinked"]) };
    const places = fresh ? await this.#places() : null;
    const observation: Observation = { ...changed, places };
    this.#lastLook.delete(task);
    this.#lastLook.set(task, { ...looked, places });
    this.#forgetOldest(this.#lastLook);
    return { kind: "observed", observation };
  }

  #numbered(task: string, observation: unknown, opened: unknown): unknown {
    const handles = handlesOf(opened);
    if (typeof observation !== "object" || observation === null || handles === null) {
      return observation;
    }
    const open: unknown = Reflect.get(observation, "open");
    if (!Array.isArray(open) || open.length !== handles.length) {
      return observation;
    }
    const numbers = this.#numbers.get(task) ?? { next: 1, byHandle: new Map<number, number>(), shown: new Map<number, number>() };
    this.#numbers.delete(task);
    this.#numbers.set(task, numbers);
    this.#forgetOldest(this.#numbers);
    const assigned = numberWindows(handles, numbers);
    return { ...observation, open: open.map((window: unknown, index) => (typeof window === "object" && window !== null ? { ...window, number: assigned[index] } : window)) };
  }

  async #downloadsOf(task: string, settled: boolean): Promise<ScreenDownloads | null> {
    const fetched = this.#fetched.get(task);
    const now = fetched === undefined ? null : await this.#options.downloads?.();
    if (fetched === undefined || now === null || now === undefined) {
      return null;
    }
    const seen = fetchedSince(now, fetched);
    if (settled) {
      fetched.before = null;
    }
    return seen;
  }

  async #finishedOf(task: string): Promise<readonly string[]> {
    const fetched = this.#fetched.get(task);
    const now = fetched === undefined ? null : await this.#options.downloads?.();
    return fetched === undefined || now === null || now === undefined ? [] : fetchedSince(now, fetched).finished;
  }

  async #beforeMove(task: string, list: () => Promise<readonly string[] | null>): Promise<void> {
    const now = await list();
    if (now === null) {
      return;
    }
    const names = new Set(now);
    const fetched = this.#fetched.get(task);
    if (fetched !== undefined) {
      fetched.before = names;
      return;
    }
    this.#fetched.set(task, { base: names, before: names });
    this.#forgetOldest(this.#fetched);
  }

  async #spot(worker: HandWorker, { task_id: task, point }: SpotCommand, signal: AbortSignal): Promise<Sent> {
    if (this.#looked !== task) {
      return failure(lookFirst);
    }
    const result = await worker.send({ op: "spot", x: point.x, y: point.y }, { signal, timeoutMs: spotMs });
    if (result.stopped) {
      return finished("stopped", "Stopped before it finished.");
    }
    const read = ScreenSpot.safeParse({ kind: result.data["kind"], name: result.data["name"], password: result.data["password"] });
    const spot = result.ok && read.success ? read.data : null;
    this.#spots.set(task, { point, spot });
    return { kind: "spotted", spot };
  }

  async #move(worker: HandWorker, { task_id: task, move, confirmed }: MoveCommand, signal: AbortSignal): Promise<Sent> {
    const last = this.#lastLook.get(task);
    if (last !== undefined && !this.#movedFrom.has(task)) {
      this.#movedFrom.set(task, last);
      this.#forgetOldest(this.#movedFrom);
    }
    if (move.name === "pause") {
      const downloading = this.#options.downloading;
      return move.download === true && downloading !== undefined ? awaitDownload(move.seconds, signal, downloading, this.#options.downloadCheckMs ?? 1000, await this.#finishedOf(task)) : this.#waitWatching(worker, move.seconds, signal);
    }
    if (move.name === "read") {
      const page = pageAddress(move.file);
      const place = page ?? move.file;
      this.#options.saw?.({ kind: "page", task, place, lines: [] });
      const seeing = last === undefined ? this.#observe(worker, { kind: "observe", task_id: task }, signal, true).catch(() => null) : null;
      const opened = page !== null && this.#options.readPage !== undefined ? await this.#options.readPage(page, signal) : await (this.#options.readFile ?? ((file: string) => readNamed(file, homePlaces())))(move.file);
      if (signal.aborted) {
        return finished("stopped", "Stopped before it finished.");
      }
      if (opened.kind === "unread") {
        return finished("failed", opened.detail);
      }
      this.#options.saw?.({ kind: "page", task, place, lines: glimpse(opened.reading.text) });
      await seeing;
      this.#readings.set(task, opened.reading);
      this.#forgetOldest(this.#readings);
      return finished("done", opened.summary);
    }
    if (move.name === "run") {
      const refusal = refusesMove(move, this.#looks.get(task) ?? noSeen, null, confirmed);
      if (refusal !== null) {
        this.#options.refused?.(refusal);
        return finished("refused", refusal);
      }
      const done = await (this.#options.runCommand ?? runCommand)(move.command, signal);
      if (done.kind === "stopped") {
        return finished("stopped", "Stopped before it finished.");
      }
      if (done.kind === "unrun") {
        return finished("failed", done.detail);
      }
      this.#ran.set(task, done.ran);
      this.#forgetOldest(this.#ran);
      return finished(done.worked ? "done" : "failed", done.summary);
    }
    const read = this.#spots.get(task);
    const spot = move.name === "click" && move.point !== null && read !== undefined && read.point.x === move.point.x && read.point.y === move.point.y ? read.spot : null;
    const refusal = refusesMove(move, this.#looks.get(task) ?? noSeen, spot, confirmed);
    if (refusal !== null) {
      this.#options.refused?.(refusal);
      return finished("refused", refusal);
    }
    if (move.name !== "open" && this.#looked !== task) {
      return failure(lookFirst);
    }
    const handle = move.name === "open" && move.window !== null ? (this.#numbers.get(task)?.shown.get(move.window) ?? null) : null;
    if (move.name === "open" && move.window !== null && handle === null) {
      return finished("failed", `There is no open window number ${move.window} on my last look. Look again and choose from the list.`);
    }
    const sealed = move.name === "secret" ? await this.#unseal(task, move, signal) : null;
    if (sealed !== null && sealed.kind === "finished") {
      return sealed;
    }
    const note = move.name === "type" ? await (this.#options.notePath ?? notePath)(move.text, move.enter) : null;
    if (note?.stop === true) {
      return finished("failed", clip(note.words, detailLimit));
    }
    this.#showScreen(task, move);
    this.#looked = null;
    this.#spots.delete(task);
    const listing = this.#options.downloads;
    if (listing !== undefined) {
      await this.#beforeMove(task, listing);
    }
    const request: HandRequest =
      move.name === "open" ? { op: "open_app", app: move.app, open: move.open, profile: move.profile, window: handle, task }
      : move.name === "secret" ? { op: "move", move: { kind: "secret", text: sealed?.kind === "sealed" ? sealed.secret : "", mark: move.mark } }
      : { op: "move", move: handMove(move) };
    const aside = request.op === "move" ? this.#options.stepAside : undefined;
    aside?.(true);
    const result = await worker.send(request, { signal, timeoutMs: moveTimeMs(move) }).finally(() => aside?.(false));
    this.#remember(task, result);
    if (result.stopped) {
      return finished("stopped", "Stopped before it finished.");
    }
    if (move.name === "secret") {
      return finished(result.ok ? "done" : "failed", result.ok ? sealedFillWords : clip(result.detail, detailLimit) || "The hands gave no answer.");
    }
    return finished(result.ok ? "done" : "failed", clip([note?.words ?? "", result.detail].filter(Boolean).join(" "), detailLimit) || "The hands gave no answer.");
  }

  async #waitWatching(worker: HandWorker, seconds: number, signal: AbortSignal): Promise<Sent> {
    const started = Date.now();
    const waited = new AbortController();
    const full = pause(seconds, AbortSignal.any([signal, waited.signal]));
    const own = this.#options.ownWindows?.() ?? [];
    const look = async () => eyesOf(await worker.send({ op: "eyes", own }, { timeoutMs: spotMs }));
    const settled = async (): Promise<Sent | null> => {
      let first: number | null = null;
      while (!signal.aborted && !waited.signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, this.#options.eyesEveryMs ?? 250));
        if (signal.aborted || waited.signal.aborted) {
          return null;
        }
        const eyes = await look();
        if (eyes === null) {
          return null;
        }
        if (!eyes.awake) {
          continue;
        }
        first ??= eyes.moves;
        if (eyes.moves > first && eyes.still >= settledMs) {
          return finished("done", `Waited ${((Date.now() - started) / 1000).toFixed(1)} seconds, until the screen changed and settled.`);
        }
      }
      return null;
    };
    const early = await Promise.race([full, settled().catch(() => null)]);
    if (early === null) {
      return full;
    }
    waited.abort();
    return early;
  }

  async #places(): Promise<SavedPlace[] | null> {
    const reading = this.#options.places;
    if (reading === undefined) {
      return null;
    }
    try {
      return [...(await reading())];
    } catch {
      return [];
    }
  }

  async #unseal(task: string, move: ScreenSecret, signal: AbortSignal): Promise<{ readonly kind: "sealed"; readonly secret: string } | Extract<Sent, { kind: "finished" }>> {
    const ask = this.#options.askSecret;
    if (ask === undefined) {
      return { kind: "finished", finished: { outcome: "failed", detail: noSealWords, output: null } };
    }
    const secret = await ask({ kind: move.kind, digits: move.digits, asking: move.asking, place: this.#looks.get(task)?.place ?? "" }, signal);
    if (signal.aborted) {
      return { kind: "finished", finished: { outcome: "stopped", detail: "Stopped before it finished.", output: null } };
    }
    if (secret === null) {
      return { kind: "finished", finished: { outcome: "refused", detail: unsealedWords, output: null } };
    }
    return { kind: "sealed", secret };
  }

  async #ownWindowsInFront(worker: HandWorker, signal: AbortSignal): Promise<readonly number[]> {
    const own = this.#options.ownWindows?.() ?? [];
    if (own.length === 0) {
      return [];
    }
    const front = await worker.send({ op: "front" }, { signal, timeoutMs: spotMs });
    const window = front.data["window"];
    return front.ok && typeof window === "number" && own.includes(window) ? own : [];
  }

  #deliver(commandId: string, sent: Sent): void {
    switch (sent.kind) {
      case "finished":
        this.#send({ command_id: commandId, ...sent.finished });
        return;
      case "observed": {
        const observed = this.#options.observed;
        if (observed === undefined) {
          this.#send({ command_id: commandId, outcome: "failed", detail: cannotSend, output: null });
          return;
        }
        void observed({ command_id: commandId, observation: sent.observation }).catch(() => {});
        return;
      }
      case "spotted": {
        const spotted = this.#options.spotted;
        if (spotted === undefined) {
          this.#send({ command_id: commandId, outcome: "failed", detail: cannotSend, output: null });
          return;
        }
        void spotted({ command_id: commandId, spot: sent.spot }).catch(() => {});
        return;
      }
    }
  }

  #run(commandId: string, command: RunStepCommand): void {
    const abort = new AbortController();
    this.#running.set(command.step_id, { commandId, taskId: command.task_id, abort });
    const finish = (finished: Finished) => {
      if (this.#running.get(command.step_id)?.commandId !== commandId) {
        return;
      }
      this.#running.delete(command.step_id);
      this.#send({ command_id: commandId, ...finished });
    };
    if (command.action.name === "wait") {
      this.#wait(command.action.seconds, abort.signal, finish);
      return;
    }
    void this.#act(commandId, command, abort.signal).then(finish, (error: unknown) =>
      finish({ outcome: "failed", detail: clip(error instanceof Error ? error.message : String(error), detailLimit), output: null }),
    );
  }

  #wait(seconds: number, signal: AbortSignal, finish: (finished: Finished) => void): void {
    const started = Date.now();
    const timer = setTimeout(() => finish({ outcome: "done", detail: `Waited ${seconds} seconds.`, output: null }), seconds * 1000);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        finish({ outcome: "stopped", detail: `Stopped after ${Math.floor((Date.now() - started) / 1000)} of ${seconds} seconds.`, output: null });
      },
      { once: true },
    );
  }

  async #act(commandId: string, command: RunStepCommand, signal: AbortSignal): Promise<Finished> {
    const worker = this.#options.worker;
    if (worker === undefined || worker === null) {
      return { outcome: "failed", detail: noHands, output: null };
    }
    if (command.action.name === "click" && !this.#windows.has(command.task_id)) {
      return { outcome: "failed", detail: noWindow, output: null };
    }
    const pump = new OutputPump(commandId, this.#options.output, this.#options.flushMs ?? 200);
    const result = await worker.send(this.#request(command), { signal, onOutput: (text) => pump.push(text), timeoutMs: timeLimitMs(command.action) });
    await pump.close();
    this.#remember(command.task_id, result);
    const output = command.action.name === "run_script" ? (this.#outputOf(result) ?? pump.seen()) : null;
    if (result.stopped) {
      return { outcome: "stopped", detail: "Stopped before it finished.", output };
    }
    return { outcome: result.ok ? "done" : "failed", detail: clip(result.detail, detailLimit) || "The hands gave no answer.", output };
  }

  #request({ task_id: task, action }: RunStepCommand): HandRequest {
    const window = this.#windows.get(task) ?? null;
    switch (action.name) {
      case "open_app":
        return { op: "open_app", app: action.app, open: action.open, task };
      case "type_text":
        return { op: "type_text", window, title: window === null ? action.into : null, text: action.text };
      case "click":
        return { op: "click", window, title: null, on: action.on };
      case "take_screenshot":
        return { op: "screenshot", window, task };
      case "run_script":
        return { op: "run_script", language: action.language, code: action.code, task, timeout_seconds: scriptSeconds };
      case "wait":
        throw new Error("A wait step needs no hands.");
    }
  }

  #remember(taskId: string, result: HandResult): void {
    const window = result.data["window"];
    if (typeof window !== "number" || window <= 0) {
      return;
    }
    this.#windows.delete(taskId);
    this.#windows.set(taskId, window);
    this.#forgetOldest(this.#windows);
  }

  #forgetOldest(remembered: Map<string, unknown>): void {
    if (remembered.size > rememberedTasks) {
      const [oldest] = remembered.keys();
      if (oldest !== undefined) {
        remembered.delete(oldest);
      }
    }
  }

  #outputOf(result: HandResult): string | null {
    const output = result.data["output"];
    if (typeof output !== "string" || output.trim().length === 0) {
      return null;
    }
    return lastOf(output.trimEnd(), safetyLimits.stepOutput);
  }

  #send(report: CommandReport): void {
    void this.#options.report(report).catch(() => {});
  }

  #currentGuard(): CommandGuard | null {
    const trust = this.#options.trust();
    if (trust?.serverKey == null) {
      return null;
    }
    const key = `${trust.deviceId}:${trust.serverKey}`;
    if (this.#guard?.key !== key) {
      this.#guard = { key, guard: new CommandGuard(trust.serverKey, trust.deviceId) };
    }
    return this.#guard.guard;
  }
}
