import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nothingChanged, pictureChanged, unsealedWords, type CommandBody, type CommandFrame, type CommandReport, type DeviceAction, type Observation, type ObservationReport, type RemoteAction, type ScreenMove, type SpotReport, type StepOutputChunk } from "@venom/contracts";
import { commandText, newKeyPair, signText, unconfirmedMoveWords, unconfirmedScriptWords } from "@venom/safety/device";
import { describe, expect, it } from "vitest";
import type { HandRequest, HandResult, SendOptions } from "../src/main/hand-helper.ts";
import type { Vision } from "../src/shared/bridge.ts";
import { changesSince, downloadNames, downloadsBusy, Hands, withBlinks, type HandsOptions, type HandsWatch, type HandWorker } from "../src/main/hands.ts";

const server = newKeyPair();
const deviceId = randomUUID();
const accountId = randomUUID();

interface Call {
  readonly request: HandRequest;
  readonly timeoutMs: number | undefined;
}

interface Bench {
  readonly hands: Hands;
  readonly calls: Call[];
  readonly reports: CommandReport[];
  readonly chunks: StepOutputChunk[];
  readonly refusals: string[];
  readonly sights: (ObservationReport | SpotReport)[];
  reported(count: number): Promise<CommandReport[]>;
  answered(count: number): Promise<(CommandReport | ObservationReport | SpotReport)[]>;
}

type Answer = (request: HandRequest, options: SendOptions) => Promise<HandResult>;

const ok = (detail: string, data: Record<string, unknown> = {}): HandResult => ({ ok: true, stopped: false, detail, data });

function bench(answer: Answer | null, own: readonly number[] = [], watch?: HandsWatch, more: Pick<HandsOptions, "downloading" | "downloadCheckMs" | "downloads" | "saw" | "stepAside" | "lookAfterMoves" | "readFile" | "readPage" | "runCommand" | "askSecret" | "places" | "stirred" | "eyesEveryMs" | "notePath"> = {}): Bench {
  const calls: Call[] = [];
  const reports: CommandReport[] = [];
  const sights: (ObservationReport | SpotReport)[] = [];
  const answers: (CommandReport | ObservationReport | SpotReport)[] = [];
  const chunks: StepOutputChunk[] = [];
  const refusals: string[] = [];
  const waiters = new Set<() => void>();
  const worker: HandWorker | null =
    answer === null
      ? null
      : {
          send: (request, options = {}) => {
            calls.push({ request, timeoutMs: options.timeoutMs });
            return answer(request, options);
          },
        };
  const hands = new Hands({
    trust: () => ({ deviceId, pair: newKeyPair(), serverKey: server.publicKey }),
    report: async (report) => {
      reports.push(report);
      answers.push(report);
      for (const wake of [...waiters]) wake();
    },
    observed: async (report) => {
      sights.push(report);
      answers.push(report);
      for (const wake of [...waiters]) wake();
    },
    spotted: async (report) => {
      sights.push(report);
      answers.push(report);
      for (const wake of [...waiters]) wake();
    },
    ownWindows: () => own,
    output: async (chunk) => {
      chunks.push(chunk);
    },
    refused: (reason) => refusals.push(reason),
    worker,
    flushMs: 5,
    ...(watch === undefined ? {} : { watch }),
    ...more,
  });
  const until = <T>(list: T[], count: number) =>
    new Promise<T[]>((resolve) => {
      const check = () => {
        if (list.length >= count) {
          waiters.delete(check);
          resolve(list.slice(0, count));
        }
      };
      waiters.add(check);
      check();
    });
  return {
    hands,
    calls,
    reports,
    chunks,
    refusals,
    sights,
    reported: (count) => until(reports, count),
    answered: (count) => until(answers, count),
  };
}

function signed(body: CommandBody): { readonly frame: CommandFrame; readonly commandId: string } {
  const commandId = randomUUID();
  const now = Date.now();
  const payload = JSON.stringify({
    command_id: commandId,
    account_id: accountId,
    device_id: deviceId,
    issued_at: new Date(now).toISOString(),
    expires_at: new Date(now + 30_000).toISOString(),
    body,
  });
  return { commandId, frame: { type: "command", command: { payload, signature: signText(server, commandText(payload)) } } };
}

function frame(taskId: string, action: DeviceAction, confirmed = false): { readonly frame: CommandFrame; readonly commandId: string } {
  return signed({ kind: "run_step", task_id: taskId, step_id: randomUUID(), action, confirmed });
}

const script: DeviceAction = { name: "run_script", language: "powershell", purpose: "List the work folder", code: "Get-ChildItem" };

describe("the hands on this computer", () => {
  it("refuses a script nobody said yes to, without touching the hands", async () => {
    const { hands, calls, reported, refusals } = bench(async () => ok("ran"));
    const { frame: unconfirmed, commandId } = frame(randomUUID(), script);
    hands.receive(unconfirmed);
    expect(await reported(1)).toEqual([{ command_id: commandId, outcome: "refused", detail: unconfirmedScriptWords, output: null }]);
    expect(calls).toEqual([]);
    expect(refusals).toEqual([unconfirmedScriptWords]);
  });

  it("runs a confirmed script in the task's work folder, streams its output in order and keeps it with the result", async () => {
    const { hands, calls, reported, chunks } = bench(async (_request, { onOutput }) => {
      onOutput?.("first line");
      onOutput?.("second line");
      return ok("The script finished.", { output: "first line\r\nsecond line\r\n", exit_code: 0 });
    });
    const task = randomUUID();
    const { frame: confirmed, commandId } = frame(task, script, true);
    hands.receive(confirmed);
    const [report] = await reported(1);
    expect(calls).toEqual([{ request: { op: "run_script", language: "powershell", code: "Get-ChildItem", task, timeout_seconds: 300 }, timeoutMs: 320_000 }]);
    expect(chunks).toEqual([{ command_id: commandId, sequence: 0, text: "first line\nsecond line\n" }]);
    expect(report).toEqual({ command_id: commandId, outcome: "done", detail: "The script finished.", output: "first line\r\nsecond line" });
  });

  it("remembers the window a task opened, and types and clicks only there", async () => {
    const { hands, calls, reported } = bench(async (request) => (request.op === "open_app" ? ok("Opened Notepad: Untitled - Notepad.", { window: 4242 }) : ok("Done.")));
    const task = randomUUID();
    hands.receive(frame(task, { name: "open_app", app: "Notepad", open: null }).frame);
    await reported(1);
    hands.receive(frame(task, { name: "type_text", text: "Milk", into: "the Notepad window" }).frame);
    await reported(2);
    hands.receive(frame(task, { name: "click", on: "File" }).frame);
    await reported(3);
    hands.receive(frame(randomUUID(), { name: "type_text", text: "Eggs", into: "the Notepad window" }).frame);
    await reported(4);
    expect(calls.map((call) => call.request)).toEqual([
      { op: "open_app", app: "Notepad", open: null, task },
      { op: "type_text", window: 4242, title: null, text: "Milk" },
      { op: "click", window: 4242, title: null, on: "File" },
      { op: "type_text", window: null, title: "the Notepad window", text: "Eggs" },
    ]);
  });

  it("clicks nothing when no step of the task opened a window", async () => {
    const { hands, calls, reported } = bench(async () => ok("Clicked."));
    hands.receive(frame(randomUUID(), { name: "click", on: "Random article" }).frame);
    const [report] = await reported(1);
    expect(report?.outcome).toBe("failed");
    expect(report?.detail).toContain("Nothing was clicked.");
    expect(calls).toEqual([]);
  });

  it("stops a running action at once and reports it as stopped", async () => {
    const { hands, reported } = bench(
      (_request, { signal }) =>
        new Promise((resolve) => signal?.addEventListener("abort", () => resolve({ ok: false, stopped: true, detail: "Stopped.", data: {} }), { once: true })),
    );
    const task = randomUUID();
    hands.receive(frame(task, script, true).frame);
    expect(hands.busy).toBe(true);
    expect(hands.haltTask(task)).toBe(1);
    const [report] = await reported(1);
    expect([report?.outcome, report?.detail, hands.busy]).toEqual(["stopped", "Stopped before it finished.", false]);
  });

  it("keeps the output a script printed before it was stopped", async () => {
    const { hands, reported } = bench(
      (_request, { signal, onOutput }) =>
        new Promise((resolve) => {
          onOutput?.("1");
          onOutput?.("2");
          onOutput?.("3");
          signal?.addEventListener("abort", () => resolve({ ok: false, stopped: true, detail: "Stopped.", data: {} }), { once: true });
        }),
    );
    const task = randomUUID();
    hands.receive(frame(task, script, true).frame);
    hands.haltTask(task);
    const [report] = await reported(1);
    expect([report?.outcome, report?.output]).toEqual(["stopped", "1\n2\n3"]);
  });

  it("says plainly when this computer has no hands, and keeps long answers short", async () => {
    const without = bench(null);
    without.hands.receive(frame(randomUUID(), { name: "take_screenshot" }).frame);
    expect((await without.reported(1))[0]?.detail).toBe("This computer has no working hands right now, so this step could not run.");

    const wordy = bench(async () => ({ ok: false, stopped: false, detail: "x".repeat(500), data: {} }));
    wordy.hands.receive(frame(randomUUID(), { name: "take_screenshot" }).frame);
    const [report] = await wordy.reported(1);
    expect([report?.outcome, report?.detail?.length]).toEqual(["failed", 300]);
  });
});

const look: Observation = {
  picture: "QUJD",
  width: 1280,
  height: 720,
  window: "Untitled - Notepad",
  app: "Notepad",
  calm: true,
  open: [],
  downloads: null,
  changed: null,
  reading: null,
  ran: null,
  places: null,
  marks: [
    { id: 1, kind: "box", name: "Text editor", editable: true, password: false, box: { x: 10, y: 80, width: 1200, height: 600 } },
    { id: 2, kind: "button", name: "Buy now", editable: false, password: false, box: { x: 1100, y: 20, width: 90, height: 30 } },
    { id: 3, kind: "box", name: "Password", editable: true, password: true, box: { x: 400, y: 20, width: 200, height: 30 } },
  ],
  focused: 1,
};

const looked = (window: number, seen: Observation = look, opened: readonly number[] = seen.open.map(({ number }) => 7000 + number)) =>
  ok(`Looked at the screen and '${seen.window}', and found ${seen.marks.length} things to use.`, { observation: seen, opened, window });

describe("the hands in VENOM's look, think, act loop", () => {
  it("looks at the task's window and sends back what it saw", async () => {
    const { hands, calls, answered } = bench(async (request) => (request.op === "open_app" ? ok("Opened Notepad.", { window: 4242 }) : looked(4242)));
    const task = randomUUID();
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "open", app: "Notepad", open: null, profile: null, window: null }, confirmed: false }).frame);
    await answered(1);
    const { frame: observe, commandId } = signed({ kind: "observe", task_id: task });
    hands.receive(observe);
    const [, sight] = await answered(2);
    expect(sight).toEqual({ command_id: commandId, observation: look });
    expect(calls.map((call) => [call.request, call.timeoutMs])).toEqual([
      [{ op: "open_app", app: "Notepad", open: null, profile: null, window: null, task }, 40_000],
      [{ op: "observe", window: 4242, desktop: false, own: [] }, 60_000],
    ]);
  });

  it("looks at the window just behind VENOM's own window, keeps working in it, and can look past its own window again if that one closes", async () => {
    const { hands, calls, answered } = bench(async (request) => (request.op === "front" ? ok("The window in front.", { window: 77 }) : request.op === "observe" ? looked(4242) : ok("Pressed enter.", { window: 4242 })), [77]);
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "key", key: "enter" }, confirmed: false }).frame);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(3);
    expect(calls.map((call) => call.request)).toEqual([
      { op: "front" },
      { op: "observe", window: null, behind: [77], own: [77] },
      { op: "move", move: { kind: "key", key: "enter" } },
      { op: "observe", window: 4242, behind: [77], own: [77] },
    ]);
  });

  it("tells the watcher when it works for a job and when it moves, so it can tell her hand from its own", async () => {
    const seen: string[] = [];
    const watch: HandsWatch = {
      started: (taskId, moving) => seen.push(`${taskId === task ? "job" : "other"} started ${moving ? "moving" : "looking"}`),
      finished: (taskId, moving) => seen.push(`${taskId === task ? "job" : "other"} finished ${moving ? "moving" : "looking"}`),
    };
    const task = randomUUID();
    const { hands, answered } = bench(async (request) => (request.op === "front" ? ok("The window in front.", { window: 77 }) : request.op === "observe" ? looked(4242) : ok("Pressed enter.", { window: 4242 })), [77], watch);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "key", key: "enter" }, confirmed: false }).frame);
    await answered(2);
    expect(seen).toEqual(["job started looking", "job finished looking", "job started moving", "job finished moving"]);
  });

  it("looks only at the desktop when nothing is behind VENOM's own window", async () => {
    const desktop = { ...look, window: "", app: "", marks: [], focused: null };
    const { hands, calls, answered } = bench(async (request) => (request.op === "front" ? ok("The window in front.", { window: 77 }) : looked(0, desktop)), [77]);
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(2);
    expect(calls.map((call) => call.request)).toEqual([
      { op: "front" },
      { op: "observe", window: null, behind: [77], own: [77] },
      { op: "front" },
      { op: "observe", window: null, behind: [77], own: [77] },
    ]);
  });

  it("makes one move on the window it looked at, then wants a fresh look", async () => {
    const { hands, calls, answered } = bench(async (request) => (request.op === "observe" ? looked(4242) : ok("Typed 4 characters into mark 1 'Text editor' and checked that it arrived.", { window: 4242 })));
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    const typing = { kind: "move", task_id: task, move_id: randomUUID(), move: { name: "type", text: "Milk", mark: 1, enter: false }, confirmed: false } as const;
    const { frame: first, commandId } = signed(typing);
    hands.receive(first);
    const [, done] = await answered(2);
    expect(done).toEqual({ command_id: commandId, outcome: "done", detail: "Typed 4 characters into mark 1 'Text editor' and checked that it arrived.", output: null });
    hands.receive(signed(typing).frame);
    const [, , again] = await answered(3);
    expect(again).toMatchObject({ outcome: "failed", detail: "VENOM must look at the screen again before this move, so it did nothing." });
    expect(calls.map((call) => [call.request.op, call.timeoutMs])).toEqual([["observe", 60_000], ["move", 25_400]]);
  });

  it("types nothing when the path cannot exist, and says what is really there", async () => {
    const { hands, calls, answered } = bench(async (request) => (request.op === "observe" ? looked(4242) : ok("Typed.")), [], undefined, { notePath: async () => ({ stop: true, words: "The folder does not exist." }) });
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "type", text: "C:\\no\\drums.mid", mark: 1, enter: true }, confirmed: false }).frame);
    const [, done] = await answered(2);
    expect(done).toMatchObject({ outcome: "failed", detail: "The folder does not exist." });
    expect(calls.map((call) => call.request.op)).toEqual(["observe"]);
  });

  it("sends the next look with a move that worked, so the next move needs no separate look, and none with a move that failed", async () => {
    let typed = 0;
    const { hands, calls, answered } = bench(
      async (request) => {
        if (request.op === "observe") {
          return looked(4242);
        }
        typed += 1;
        return typed === 3 ? { ok: false, stopped: false, detail: "The text did not arrive.", data: {} } : ok("Typed 4 characters into mark 1 'Text editor' and checked that it arrived.", { window: 4242 });
      },
      [],
      undefined,
      { lookAfterMoves: true },
    );
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    const typing = () => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "type", text: "Milk", mark: 1, enter: false }, confirmed: false } as const).frame;
    hands.receive(typing());
    const [, first] = await answered(2);
    hands.receive(typing());
    const [, , second] = await answered(3);
    hands.receive(typing());
    const [, , , third] = await answered(4);
    const sights = [first, second, third].map((answer) => (answer !== undefined && "outcome" in answer ? [answer.outcome, answer.observation?.window ?? null] : null));
    expect(sights).toEqual([
      ["done", "Untitled - Notepad"],
      ["done", "Untitled - Notepad"],
      ["failed", null],
    ]);
    expect(calls.map((call) => call.request.op)).toEqual(["observe", "move", "observe", "move", "observe", "move"]);
  });

  it("reads a file without touching the screen, hands its text to the very next look only, and says when it cannot", async () => {
    const asked: string[] = [];
    const { hands, calls, answered } = bench(async () => looked(4242), [], undefined, {
      lookAfterMoves: true,
      readFile: async (file) => {
        asked.push(file);
        return file === "Participants_BIC"
          ? { kind: "read", reading: { file: "C:\\Users\\her\\Downloads\\Participants_BIC.xlsx", text: "1: Umwalimu SACCO", cut: false }, summary: 'Read "Participants_BIC.xlsx" straight from the disk: 1 sheet, 1 row.' }
          : { kind: "unread", detail: 'I could not find a file named "budget" in Downloads, Documents or Desktop.' };
      },
    });
    const task = randomUUID();
    const reading = (file: string) => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "read", file }, confirmed: false } as const).frame;
    hands.receive(reading("Participants_BIC"));
    const [first] = await answered(1);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    const [, again] = await answered(2);
    hands.receive(reading("budget"));
    const [, , missing] = await answered(3);

    expect(first !== undefined && "outcome" in first && [first.outcome, first.detail, first.observation?.reading]).toEqual([
      "done",
      'Read "Participants_BIC.xlsx" straight from the disk: 1 sheet, 1 row.',
      { file: "C:\\Users\\her\\Downloads\\Participants_BIC.xlsx", text: "1: Umwalimu SACCO", cut: false },
    ]);
    expect(again !== undefined && "observation" in again && again.observation?.reading).toBeNull();
    expect(missing).toMatchObject({ outcome: "failed", detail: 'I could not find a file named "budget" in Downloads, Documents or Desktop.' });
    expect(asked).toEqual(["Participants_BIC", "budget"]);
    expect(calls.map((call) => call.request.op)).toEqual(["observe", "observe"]);
  });

  it("reads a web page with one look in all, because reading never changes the screen", async () => {
    const reading = { file: "https://rdb.rw/contact", text: "Open 7:00 to 17:00", cut: false };
    const { hands, calls, answered } = bench(async () => looked(4242), [], undefined, {
      lookAfterMoves: true,
      readPage: async (address) => ({ kind: "read", reading: { ...reading, file: address }, summary: "Read the web page." }),
      readFile: async () => ({ kind: "unread", detail: "That is not a file." }),
    });
    const task = randomUUID();
    const read = () => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "read", file: reading.file }, confirmed: false } as const).frame;
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(read());
    const [, first] = await answered(2);
    hands.receive(read());
    const [, , second] = await answered(3);
    expect([first, second].map((answer) => answer !== undefined && "outcome" in answer && [answer.outcome, answer.observation?.window, answer.observation?.reading])).toEqual([
      ["done", "Untitled - Notepad", reading],
      ["done", "Untitled - Notepad", reading],
    ]);
    expect(calls.map((call) => call.request.op)).toEqual(["observe"]);
  });

  it("looks at the screen while the first page is still loading, and answers with both", async () => {
    const order: string[] = [];
    const { hands, calls, answered } = bench(async () => (order.push("looked"), looked(4242)), [], undefined, {
      lookAfterMoves: true,
      places: async () => [],
      readPage: async (address) => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        order.push("read");
        return { kind: "read", reading: { file: address, text: "Python 3.15.3", cut: false }, summary: "Read the web page." };
      },
    });
    hands.receive(signed({ kind: "move", task_id: randomUUID(), move_id: randomUUID(), move: { name: "read", file: "https://www.python.org/" }, confirmed: false }).frame);
    const [answer] = await answered(1);
    expect(order).toEqual(["looked", "read"]);
    expect(calls).toHaveLength(1);
    expect(answer).toMatchObject({ outcome: "done", observation: { window: "Untitled - Notepad", places: [], reading: { file: "https://www.python.org/" } } });
  });

  it("shows on her computer what it sees: the screen, the spot it is about to click, and the lines of a page", async () => {
    const visions: Vision[] = [];
    const { hands, answered } = bench(async () => looked(4242), [], undefined, {
      saw: (vision) => visions.push(vision),
      readPage: async (address) => ({ kind: "read", reading: { file: address, cut: false, text: "Python  3.15.3\n\n \nDec. 8, 2026" }, summary: "Read the web page." }),
    });
    const task = randomUUID();
    const move = (made: ScreenMove) => hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: made, confirmed: false }).frame);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    move({ name: "read", file: "https://www.python.org/" });
    await answered(2);
    move({ name: "click", mark: 1, point: null, double: false });
    await answered(3);
    expect(visions.map((vision) => (vision.kind === "page" ? vision.lines : vision.aim === null ? "screen" : vision.label))).toEqual(["screen", [], ["Python 3.15.3", "Dec. 8, 2026"], expect.any(String)]);
    expect(visions.every((vision) => vision.task === task)).toBe(true);
  });

  it("brings the window of a job back to the front by itself after another job was in between", async () => {
    const { hands, calls, answered } = bench(async () => looked(4242));
    const [report, mail] = [randomUUID(), randomUUID()];
    for (const [index, task] of [report, report, mail, report].entries()) {
      hands.receive(signed({ kind: "observe", task_id: task }).frame);
      await answered(index + 1);
    }
    expect(calls.map((call) => call.request.op)).toEqual(["observe", "observe", "observe", "open_app", "observe"]);
    expect(calls[3]?.request).toMatchObject({ window: 4242, task: report });
  });

  it("runs a command without touching the screen, hands what it printed to the very next look only, and refuses a command that needs a password", async () => {
    const asked: string[] = [];
    const { hands, calls, answered, refusals } = bench(async () => looked(4242), [], undefined, {
      lookAfterMoves: true,
      runCommand: async (command) => {
        asked.push(command);
        return command.startsWith("wmic")
          ? { kind: "ran", ran: { command, output: "wmic : The term 'wmic' is not recognized", code: 1, cut: false }, worked: false, summary: "It ended with an error (code 1); it printed 1 line, in your next look." }
          : { kind: "ran", ran: { command, output: "SerialNumber\n5CG1234XYZ", code: 0, cut: false }, worked: true, summary: "Ran it in 0.8 s; it printed 2 lines, in your next look." };
      },
    });
    const task = randomUUID();
    const running = (command: string) => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "run", command }, confirmed: false } as const).frame;
    hands.receive(running("wmic bios get serialnumber"));
    const [first] = await answered(1);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    const [, error] = await answered(2);
    hands.receive(running("Get-CimInstance Win32_BIOS | Select-Object SerialNumber"));
    const [, , second] = await answered(3);
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    const [, , , again] = await answered(4);
    hands.receive(running("Get-Credential"));
    const [, , , , secret] = await answered(5);

    expect(first).toMatchObject({ outcome: "failed", detail: "It ended with an error (code 1); it printed 1 line, in your next look." });
    expect(error !== undefined && "observation" in error && error.observation?.ran?.output).toBe("wmic : The term 'wmic' is not recognized");
    expect(second !== undefined && "outcome" in second && [second.outcome, second.detail, second.observation?.ran]).toEqual([
      "done",
      "Ran it in 0.8 s; it printed 2 lines, in your next look.",
      { command: "Get-CimInstance Win32_BIOS | Select-Object SerialNumber", output: "SerialNumber\n5CG1234XYZ", code: 0, cut: false },
    ]);
    expect(again !== undefined && "observation" in again && again.observation?.ran).toBeNull();
    expect(secret).toMatchObject({ outcome: "refused", detail: expect.stringContaining("needs a password") });
    expect(refusals).toEqual([expect.stringContaining("needs a password")]);
    expect(asked).toEqual(["wmic bios get serialnumber", "Get-CimInstance Win32_BIOS | Select-Object SerialNumber"]);
    expect(calls.map((call) => call.request.op)).toEqual(["observe", "observe", "observe"]);
  });

  it("lets its moves pass through VENOM's own popup only while a move runs, even when the move fails", async () => {
    const aside: boolean[] = [];
    let during: boolean | null = null;
    const { hands, answered } = bench(
      async (request) => {
        if (request.op === "observe") {
          return looked(4242);
        }
        during = aside.at(-1) ?? null;
        return { ok: false, stopped: false, detail: "Something else is covering mark 1 'Install', so I clicked nothing.", data: {} };
      },
      [],
      undefined,
      { stepAside: (on) => aside.push(on) },
    );
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    expect(aside.splice(0)).toEqual([true, false]);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: 1, point: null, double: false }, confirmed: false }).frame);
    const [, failed] = await answered(2);
    expect(failed).toMatchObject({ outcome: "failed" });
    expect(during).toBe(true);
    expect(aside).toEqual([true, false]);
  });

  it("refuses by itself a move that needs a yes, and never types into a password box", async () => {
    const { hands, calls, answered, refusals } = bench(async () => looked(4242));
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: 2, point: null, double: false }, confirmed: false }).frame);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "type", text: "hunter2", mark: 3, enter: false }, confirmed: true }).frame);
    const [, buy, password] = await answered(3);
    expect(buy).toMatchObject({ outcome: "refused", detail: unconfirmedMoveWords });
    expect(password).toMatchObject({ outcome: "refused", detail: expect.stringContaining("password box") });
    expect(refusals).toEqual([unconfirmedMoveWords, expect.stringContaining("password box")]);
    expect(calls.map((call) => call.request.op)).toEqual(["observe"]);
  });

  it("reads a spot and judges a click there by what it read", async () => {
    const { hands, calls, answered } = bench(async (request) =>
      request.op === "observe" ? looked(4242) : request.op === "spot" ? ok("At that spot: button 'Buy now'.", { kind: "button", name: "Buy now", password: false }) : ok("Clicked."),
    );
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    const { frame: spot, commandId } = signed({ kind: "spot", task_id: task, point: { x: 900, y: 40 } });
    hands.receive(spot);
    const [, read] = await answered(2);
    expect(read).toEqual({ command_id: commandId, spot: { kind: "button", name: "Buy now", password: false } });
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: null, point: { x: 900, y: 40 }, double: false }, confirmed: false }).frame);
    const [, , refused] = await answered(3);
    expect(refused).toMatchObject({ outcome: "refused", detail: unconfirmedMoveWords });
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: null, point: { x: 900, y: 40 }, double: false }, confirmed: true }).frame);
    const [, , , clicked] = await answered(4);
    expect(clicked).toMatchObject({ outcome: "done", detail: "Clicked." });
    expect(calls.map((call) => call.request)).toEqual([
      { op: "observe", window: null, desktop: false, own: [] },
      { op: "spot", x: 900, y: 40 },
      { op: "move", move: { kind: "click", mark: null, point: { x: 900, y: 40 }, double: false } },
    ]);
  });

  it("waits a pause without the hands, and a stop ends it at once", async () => {
    const { hands, calls, answered } = bench(async () => ok("unused"));
    const task = randomUUID();
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "pause", seconds: 5 }, confirmed: false }).frame);
    expect(hands.busy).toBe(true);
    expect(hands.haltTask(task)).toBe(1);
    const [stopped] = await answered(1);
    expect(stopped).toMatchObject({ outcome: "stopped", detail: "Stopped after 0 of 5 seconds." });
    expect([calls.length, hands.busy]).toEqual([0, false]);
  });

  it("ends a wait as soon as the screen changed and settled, and waits it out when nothing changes", async () => {
    const eyes = [{ moves: 4, still: 20 }, { moves: 4, still: 900 }, { moves: 6, still: 40 }, { moves: 6, still: 500 }];
    const { hands, calls, answered } = bench(async () => ok("Watching.", { awake: true, ...(eyes.shift() ?? { moves: 6, still: 5000 }) }), [77], undefined, { eyesEveryMs: 5 });
    const started = Date.now();
    hands.receive(signed({ kind: "move", task_id: randomUUID(), move_id: randomUUID(), move: { name: "pause", seconds: 5 }, confirmed: false }).frame);
    const [waited] = await answered(1);
    expect(waited).toMatchObject({ outcome: "done", detail: expect.stringContaining("until the screen changed and settled") });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(calls.map((call) => call.request)).toEqual(Array.from({ length: 4 }, () => ({ op: "eyes", own: [77] })));

    const still = bench(async () => ok("Watching.", { awake: true, moves: 2, still: 5000 }), [], undefined, { eyesEveryMs: 5 });
    still.hands.receive(signed({ kind: "move", task_id: randomUUID(), move_id: randomUUID(), move: { name: "pause", seconds: 1 }, confirmed: false }).frame);
    expect(await still.answered(1)).toMatchObject([{ outcome: "done", detail: "Waited 1 seconds." }]);
  });

  it("tells the gateway another window came to the front only while the brain is choosing, never during VENOM's own move", async () => {
    const stirred: string[] = [];
    let moving: Hands | null = null;
    const { hands, answered } = bench(async (request) => {
      if (request.op === "eyes") {
        moving?.stirred();
        return ok("Watching.", { awake: false, moves: 0, still: 0 });
      }
      return looked(5);
    }, [], undefined, { stirred: (taskId) => void stirred.push(taskId), eyesEveryMs: 5 });
    moving = hands;
    hands.stirred();
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.stirred();
    expect(stirred).toEqual([task]);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "pause", seconds: 1 }, confirmed: false }).frame);
    await answered(2);
    expect(stirred).toEqual([task]);
  });

  it("tells the brain about a window that opened and closed while it was not looking", () => {
    expect(withBlinks(null, [])).toBeNull();
    expect(withBlinks(["Nothing visible changed."], ["Error", "Error"])).toEqual(['A window named "Error" opened and closed again before this look.']);
    expect(withBlinks(["A download started."], undefined)).toEqual(["A download started."]);
  });

  it("waits for a download only until it finishes, and never when none is running", async () => {
    let checks = 0;
    const { hands, calls, answered } = bench(async () => ok("unused"), [], undefined, { downloading: async () => ++checks < 3, downloadCheckMs: 5 });
    const task = randomUUID();
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "pause", seconds: 60, download: true }, confirmed: false }).frame);
    const [waited] = await answered(1);
    expect(waited).toMatchObject({ outcome: "done", detail: "The download finished after 0 seconds." });
    expect([checks, calls.length]).toEqual([3, 0]);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "pause", seconds: 60, download: true }, confirmed: false }).frame);
    const [, idle] = await answered(2);
    expect(idle).toMatchObject({ outcome: "done", detail: "No download was running, so there was nothing to wait for." });
  });

  it("sees a download in progress by its unfinished file in the downloads folder", async () => {
    const folder = await mkdtemp(join(tmpdir(), "venom-downloads-"));
    await writeFile(join(folder, "mysql-installer.msi"), "done");
    expect(await downloadsBusy(folder)).toBe(false);
    await writeFile(join(folder, "Unconfirmed 4417.crdownload"), "part");
    expect(await downloadsBusy(folder)).toBe(true);
    await rm(join(folder, "Unconfirmed 4417.crdownload"));
    await writeFile(join(folder, "5628bf2b-8756-4bc6-a803-7073c27252f0.tmp"), "part");
    expect(await downloadsBusy(folder)).toBe(true);
    expect(await downloadsBusy(join(folder, "missing"))).toBe(false);
  });

  it("tells the next look which files the job's moves downloaded and whether the last move started one, without blaming a move for a download that only finished", async () => {
    const folder = await mkdtemp(join(tmpdir(), "venom-downloads-"));
    await writeFile(join(folder, "old-report.pdf"), "before the job");
    const { hands, answered } = bench(async (request) => (request.op === "observe" ? looked(4242) : ok("Clicked mark 1 'Text editor'.", { window: 4242 })), [], undefined, { downloads: () => downloadNames(folder) });
    const task = randomUUID();
    const click = () => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: 1, point: null, double: false }, confirmed: false }).frame;
    const observe = () => signed({ kind: "observe", task_id: task }).frame;
    hands.receive(observe());
    const [first] = await answered(1);
    hands.receive(click());
    await answered(2);
    await writeFile(join(folder, "node-v26.14.0-x64.msi.crdownload"), "part");
    hands.receive(observe());
    const [, , fetching] = await answered(3);
    await writeFile(join(folder, "node-v26.14.0-x64.msi"), "done");
    await rm(join(folder, "node-v26.14.0-x64.msi.crdownload"));
    hands.receive(click());
    await answered(4);
    hands.receive(observe());
    const [, , , , fetched] = await answered(5);
    expect([first, fetching, fetched].map((sight) => (sight !== undefined && "observation" in sight && sight.observation !== undefined ? sight.observation.downloads : undefined))).toEqual([
      null,
      { started: 1, going: 1, finished: [] },
      { started: 0, going: 0, finished: ["node-v26.14.0-x64.msi"] },
    ]);
  });

  it("says a wait is not needed and names the file when the job's download already finished", async () => {
    const folder = await mkdtemp(join(tmpdir(), "venom-downloads-"));
    const { hands, answered } = bench(async (request) => (request.op === "observe" ? looked(4242) : ok("Clicked mark 1 'Text editor'.", { window: 4242 })), [], undefined, {
      downloads: () => downloadNames(folder),
      downloading: () => downloadsBusy(folder),
      downloadCheckMs: 5,
    });
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: 1, point: null, double: false }, confirmed: false }).frame);
    await answered(2);
    await writeFile(join(folder, "node-v26.14.0-x64.msi"), "done");
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "pause", seconds: 60, download: true }, confirmed: false }).frame);
    const [, , waited] = await answered(3);
    expect(waited).toMatchObject({ outcome: "done", detail: 'No download is running: "node-v26.14.0-x64.msi" already finished in the Downloads folder, so that download is done.' });
  });

  it("tells the look after a move what that move changed, and keeps telling it until the screen is calm", async () => {
    const page: Observation = { ...look, window: "Download Node.js - Google Chrome", app: "Chrome", open: [{ number: 1, app: "Chrome", title: "Download Node.js - Google Chrome", tabs: [], profile: null }] };
    const opened: Observation = { ...page, window: "Node.js Setup", app: "msiexec", calm: false, open: [{ number: 2, app: "msiexec", title: "Node.js Setup", tabs: [], profile: null }, ...page.open] };
    const sights = [page, opened, { ...opened, calm: true }, { ...opened, calm: true }];
    const { hands, answered } = bench(async (request) => (request.op === "observe" ? looked(4242, sights.shift() ?? page) : ok("Clicked mark 1 'Text editor'.", { window: 4242 })));
    const task = randomUUID();
    const observe = () => signed({ kind: "observe", task_id: task }).frame;
    hands.receive(observe());
    await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: 1, point: null, double: false }, confirmed: false }).frame);
    await answered(2);
    hands.receive(observe());
    hands.receive(observe());
    hands.receive(observe());
    const answers = await answered(5);
    const told = ["The window in front is now msiexec \"Node.js Setup\"; before it was Chrome \"Download Node.js - Google Chrome\".", "A new msiexec window opened."];
    expect(answers.map((sight) => (sight !== undefined && "observation" in sight && sight.observation !== undefined ? sight.observation.changed : undefined))).toEqual([null, undefined, told, told, null]);
  });

  it("keeps each window's number for the whole job, and brings forward the very window that number named", async () => {
    const notes = { number: 1, app: "notepad", title: "Notes - Notepad", tabs: [], profile: null };
    const chat = { number: 1, app: "chrome", title: "WhatsApp - Google Chrome", tabs: ["WhatsApp", "Git - Install"], profile: null };
    const node = { number: 1, app: "chrome", title: "Download Node.js - Google Chrome", tabs: [], profile: null };
    const git = { number: 1, app: "chrome", title: "Git - Install - Google Chrome", tabs: [], profile: null };
    const sights: [Observation, number[]][] = [
      [{ ...look, open: [notes, chat, node] }, [11, 22, 33]],
      [{ ...look, open: [node, notes, chat] }, [33, 11, 22]],
      [{ ...look, open: [git, node, chat] }, [44, 33, 22]],
    ];
    const { hands, calls, answered } = bench(async (request) => {
      if (request.op !== "observe") {
        return ok("Brought the open window to the front.", { window: 33 });
      }
      const [seen, opened] = sights.shift() ?? sights[0] ?? [look, []];
      return looked(4242, seen, opened);
    });
    const task = randomUUID();
    const observe = () => signed({ kind: "observe", task_id: task }).frame;
    const bring = (window: number) => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "open", app: "Chrome", open: null, profile: null, window }, confirmed: false }).frame;
    hands.receive(observe());
    await answered(1);
    hands.receive(bring(3));
    await answered(2);
    hands.receive(observe());
    await answered(3);
    hands.receive(bring(3));
    await answered(4);
    hands.receive(observe());
    await answered(5);
    hands.receive(bring(1));
    const answers = await answered(6);
    const numbers = answers.map((answer) => (answer !== undefined && "observation" in answer && answer.observation !== undefined ? answer.observation.open.map(({ number }) => number) : null));
    expect(numbers).toEqual([[1, 2, 3], null, [3, 1, 2], null, [4, 3, 2], null]);
    expect(answers[0] !== undefined && "observation" in answers[0] && answers[0].observation !== undefined ? answers[0].observation.open[1] : null).toEqual({ ...chat, number: 2 });
    expect(calls.filter((call) => call.request.op === "open_app").map((call) => call.request)).toEqual([
      { op: "open_app", app: "Chrome", open: null, profile: null, window: 33, task },
      { op: "open_app", app: "Chrome", open: null, profile: null, window: 33, task },
    ]);
    expect(answers[5]).toMatchObject({ outcome: "failed", detail: "There is no open window number 1 on my last look. Look again and choose from the list." });
  });

  it("says plainly when nothing changed, when only the content changed, and which files and windows came and went", () => {
    const before: Observation = { ...look, open: [{ number: 1, app: "Chrome", title: "One", tabs: [], profile: null }, { number: 2, app: "Notepad", title: "Notes", tabs: [], profile: null }], downloads: { started: 0, going: 0, finished: ["old.zip"] } };
    expect(changesSince(before, before)).toEqual(["Nothing visible changed."]);
    expect(changesSince(before, before, true)).toEqual([pictureChanged]);
    expect(changesSince(before, { ...before, focused: 2 })).toEqual(["The same window stayed in front, and what it shows changed."]);
    expect(changesSince(before, { ...before, window: "Saved - Notepad" })).toEqual(['The window in front now reads "Saved - Notepad".']);
    expect(changesSince(before, { ...before, open: [{ number: 1, app: "Chrome", title: "One", tabs: [], profile: null }, { number: 3, app: "Chrome", title: "Two", tabs: [], profile: null }], downloads: { started: 1, going: 0, finished: ["old.zip", "new.msi"] } })).toEqual([
      "A new Chrome window opened.",
      "A Notepad window closed.",
      'New file in Downloads: "new.msi".',
    ]);
    expect(changesSince(before, { ...before, downloads: { started: 1, going: 1, finished: ["old.zip"] } })).toEqual(["A download started."]);
  });

  it("tells the brain that a move drew something, also when no button changed and the screen needed two looks to settle", async () => {
    const looks = [
      { redrawn: true, calm: true },
      { redrawn: true, calm: false },
      { redrawn: false, calm: true },
      { redrawn: false, calm: true },
    ];
    const { hands, answered } = bench(async (request) => {
      const next = request.op === "observe" ? looks.shift() : undefined;
      return next === undefined ? ok("Clicked.", { window: 4242 }) : ok("Looked.", { observation: { ...look, calm: next.calm }, window: 4242, redrawn: next.redrawn });
    });
    const task = randomUUID();
    const observe = () => signed({ kind: "observe", task_id: task }).frame;
    const click = () => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "click", mark: null, point: { x: 40, y: 50 }, double: false }, confirmed: false }).frame;
    for (const [index, frame] of [observe, click, observe, observe, click, observe].entries()) {
      hands.receive(frame());
      await answered(index + 1);
    }
    const sights = (await answered(6)).flatMap((answer) => ("observation" in answer && answer.observation !== undefined ? [answer.observation.changed] : []));
    expect(sights).toEqual([null, [pictureChanged], [pictureChanged], [nothingChanged]]);
  });

  it("lists the downloads folder, and nothing when it is missing", async () => {
    const folder = await mkdtemp(join(tmpdir(), "venom-downloads-"));
    await writeFile(join(folder, "setup.exe"), "done");
    expect([await downloadNames(folder), await downloadNames(join(folder, "missing"))]).toEqual([["setup.exe"], null]);
  });

  it("says so when a look cannot be read", async () => {
    const { hands, answered } = bench(async () => ok("Looked.", { observation: { picture: "not base64!" }, window: 4242 }));
    hands.receive(signed({ kind: "observe", task_id: randomUUID() }).frame);
    const [report] = await answered(1);
    expect(report).toMatchObject({ outcome: "failed", detail: "The hands sent back a look VENOM could not read." });
  });

  it("hands her remote touches and typing to the hands one after another, and reports nothing back", async () => {
    let busy = 0;
    let most = 0;
    const { hands, calls, reports } = bench(async () => {
      busy += 1;
      most = Math.max(most, busy);
      await new Promise((resolve) => setTimeout(resolve, 5));
      busy -= 1;
      return ok("Done.");
    });
    const from = randomUUID();
    hands.receive(signed({ kind: "remote", from_device_id: from, action: { kind: "click", spot: { x: 0.25, y: 0.75 } } }).frame);
    hands.receive(signed({ kind: "remote", from_device_id: from, action: { kind: "type", text: "hello" } }).frame);
    hands.receive(signed({ kind: "remote", from_device_id: from, action: { kind: "key", key: "enter" } }).frame);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls.map((call) => call.request)).toEqual([
      { op: "remote", action: { kind: "click", spot: { x: 0.25, y: 0.75 } } },
      { op: "remote", action: { kind: "type", text: "hello" } },
      { op: "remote", action: { kind: "key", key: "enter" } },
    ]);
    expect(calls.map((call) => call.timeoutMs)).toEqual([10_000, 25_500, 10_000]);
    expect([most, reports.length, hands.busy]).toEqual([1, 0, false]);
  });

  it("remembers where the text cursor is after her typing, and forgets it when she moves or clicks", async () => {
    const { hands } = bench(async (request) => ok("Done.", request.op === "remote" && request.action.kind === "type" ? { caret: { x: 0.31, y: 0.27 } } : { caret: null }));
    const from = randomUUID();
    const send = (action: RemoteAction) => hands.receive(signed({ kind: "remote", from_device_id: from, action }).frame);
    expect(hands.caret).toBeNull();
    send({ kind: "type", text: "hello" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hands.caret).toEqual({ x: 0.31, y: 0.27 });
    send({ kind: "click" });
    expect(hands.caret).toBeNull();
    send({ kind: "type", text: "!" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hands.caret).toEqual({ x: 0.31, y: 0.27 });
    send({ kind: "move", dx: 0.1, dy: 0 });
    expect(hands.caret).toBeNull();
    send({ kind: "type", text: "late" });
    send({ kind: "click" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(hands.caret).toBeNull();
  });

  it("folds her finger slides into one pointer move while the hands are busy, and keeps her tap after them", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { hands, calls } = bench(async () => {
      await gate;
      return ok("Done.");
    });
    const from = randomUUID();
    const send = (action: RemoteAction) => hands.receive(signed({ kind: "remote", from_device_id: from, action }).frame);
    send({ kind: "move", dx: 0.01, dy: 0 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    send({ kind: "move", dx: 0.25, dy: -0.5 });
    send({ kind: "move", dx: 0.75, dy: -0.75 });
    send({ kind: "click" });
    release();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(calls.map((call) => call.request)).toEqual([
      { op: "remote", action: { kind: "move", dx: 0.01, dy: 0 } },
      { op: "remote", action: { kind: "move", dx: 1, dy: -1 } },
      { op: "remote", action: { kind: "click" } },
    ]);
  });
});

describe("the sealed secret", () => {
  const sealing = (task: string, mark: number) => signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "secret", mark, kind: "code", digits: 6, asking: "GitHub wants the 6-digit code from your phone" }, confirmed: false });

  it("asks her on this computer, types the secret into the box, and never reports it back", async () => {
    const asked: unknown[] = [];
    const { hands, calls, answered } = bench(async (request) => (request.op === "observe" ? looked(4242) : ok("Filled the sealed secret into mark 3 'Password'.", { window: 4242 })), [], undefined, {
      askSecret: async (request) => {
        asked.push(request);
        return "482193";
      },
    });
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    const { frame, commandId } = sealing(task, 3);
    hands.receive(frame);
    const [, done] = await answered(2);
    expect(asked).toEqual([{ kind: "code", digits: 6, asking: "GitHub wants the 6-digit code from your phone", place: "Untitled - Notepad" }]);
    expect(calls.map((call) => call.request)).toEqual([expect.objectContaining({ op: "observe" }), { op: "move", move: { kind: "secret", text: "482193", mark: 3 } }]);
    expect(done).toEqual({ command_id: commandId, outcome: "done", detail: "Filled in the secret you sealed.", output: null });
    expect(JSON.stringify(done)).not.toContain("482193");
  });

  it("leaves the box empty when she says not now, and fails plainly with no card to show", async () => {
    const quiet = bench(async () => looked(4242), [], undefined, { askSecret: async () => null });
    const task = randomUUID();
    quiet.hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await quiet.answered(1);
    quiet.hands.receive(sealing(task, 3).frame);
    const [, kept] = await quiet.answered(2);
    expect(kept).toMatchObject({ outcome: "refused", detail: unsealedWords });
    expect(quiet.calls.map((call) => call.request.op)).toEqual(["observe"]);

    const cardless = bench(async () => looked(4242));
    const other = randomUUID();
    cardless.hands.receive(signed({ kind: "observe", task_id: other }).frame);
    await cardless.answered(1);
    cardless.hands.receive(sealing(other, 3).frame);
    const [, failed] = await cardless.answered(2);
    expect(failed).toMatchObject({ outcome: "failed", detail: "This computer cannot show the sealed card, so VENOM did not fill it in." });
  });

  it("never asks for a secret aimed at something that is not a box", async () => {
    const asked: unknown[] = [];
    const { hands, answered } = bench(async () => looked(4242), [], undefined, {
      askSecret: async (request) => {
        asked.push(request);
        return "1234";
      },
    });
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    await answered(1);
    hands.receive(sealing(task, 2).frame);
    const [, refused] = await answered(2);
    expect(refused).toMatchObject({ outcome: "refused", detail: expect.stringContaining("only into a box") });
    expect(asked).toEqual([]);
  });
});

describe("her saved places on the look", () => {
  it("hands her saved places to every fresh look, never to the look sent back with a move, and never breaks a look", async () => {
    const saved = [{ browser: "Chrome", profile: "Your Chrome", account: "cedrickngabo03@gmail.com", kind: "shortcut", title: "ASW", url: "https://console.aws.amazon.com/" }] as const;
    const { hands, answered } = bench(async (request) => (request.op === "observe" ? looked(4242) : ok("Typed 4 characters.", { window: 4242 })), [], undefined, { lookAfterMoves: true, places: async () => saved });
    const task = randomUUID();
    hands.receive(signed({ kind: "observe", task_id: task }).frame);
    const [fresh] = await answered(1);
    hands.receive(signed({ kind: "move", task_id: task, move_id: randomUUID(), move: { name: "type", text: "Milk", mark: 1, enter: false }, confirmed: false }).frame);
    const [, moved] = await answered(2);
    expect(fresh !== undefined && "observation" in fresh ? fresh.observation?.places : undefined).toEqual(saved);
    expect(moved !== undefined && "observation" in moved ? moved.observation?.places : undefined).toBeNull();

    const failing = bench(async () => looked(4242), [], undefined, {
      places: async () => {
        throw new Error("locked file");
      },
    });
    failing.hands.receive(signed({ kind: "observe", task_id: randomUUID() }).frame);
    const [still] = await failing.answered(1);
    expect(still !== undefined && "observation" in still ? still.observation?.places : undefined).toEqual([]);
  });
});
