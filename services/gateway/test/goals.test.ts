import { Advisor as AdvisorSchema, AdvisorList, engines, LaterList, NextMove as NextMoveShape, nothingChanged, Observation, OwnRule, OwnRuleList, PowerHistory, Task, TaskMove, TaskMoves, type BlockerEvent, type DeviceSession, type GatewayEvent, type MessageEvent, type MoveEvent, type ScreenMark, type TaskEvent, unsealedWords } from "@venom/contracts";
import { encode } from "jpeg-js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ownWindowWords } from "@venom/safety";
import { BrainError, type Brain } from "../src/brain.ts";
import { thumbnailOf } from "../src/thumbnail.ts";
import { askingAdvisorWords, endBriefs, youFirstWords } from "../src/words.ts";
import { choose, guardAs, handToLoop, handToLoopAt, handToLoopDirect, handToLoopReading, handToLoopStarting, hearAs, movesWith, scriptedUsage, understood, type MoveScript, type ScriptedMove as NextMove } from "../src/testing.ts";
import { actingDevice, type ActingDevice, type Screen } from "./acting-device.ts";
import { attachOverHttp, call, createEnvironment, destroyEnvironment, drillMs, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;
let gateway: RunningGateway;
let accounts = 0;
const opened: ActingDevice[] = [];

function picture(width: number, height: number): string {
  const data = Buffer.alloc(width * height * 4);
  for (let at = 0; at < width * height; at += 1) {
    data[at * 4] = (at * 7) % 256;
    data[at * 4 + 1] = (at * 13) % 256;
    data[at * 4 + 2] = (at * 29) % 256;
    data[at * 4 + 3] = 255;
  }
  return encode({ data, width, height }, 90).data.toString("base64");
}

const screenPicture = picture(1280, 800);

const marks: ScreenMark[] = [
  { id: 1, kind: "text", name: "Text editor", editable: true, password: false, box: { x: 10, y: 80, width: 1200, height: 600 } },
  { id: 2, kind: "link", name: "Log in", editable: false, password: false, box: { x: 1100, y: 10, width: 60, height: 20 } },
  { id: 3, kind: "box", name: "Password", editable: true, password: true, box: { x: 400, y: 300, width: 300, height: 30 } },
  { id: 4, kind: "button", name: "Place your order", editable: false, password: false, box: { x: 1000, y: 700, width: 120, height: 30 } },
];

const notepad: Screen = {
  look: () => Observation.parse({ picture: screenPicture, width: 1280, height: 800, window: "Untitled - Notepad", app: "Notepad", marks, focused: 1 }),
};

const typing: NextMove = {
  seen: "Notepad is open and the text editor is empty.",
  next: { kind: "move", intent: "Type the shopping list into the text editor", effects: [], move: { name: "type", text: "Milk, bread, eggs", mark: 1, enter: false } },
};

const opening: NextMove = {
  seen: "The desktop is showing.",
  next: { kind: "move", intent: "Open Notepad", effects: [], move: { name: "open", app: "Notepad", open: null, profile: null, window: null } },
};

const signingIn: NextMove = {
  seen: "Wikipedia is open.",
  next: { kind: "move", intent: "Click Log in", effects: [], move: { name: "click", mark: 2, point: null, double: false } },
};

const paying: NextMove = {
  seen: "The shop shows the basket.",
  next: { kind: "move", intent: "Click Place your order", effects: [], move: { name: "click", mark: 4, point: null, double: false } },
};

const password: NextMove = {
  seen: "A sign in page asks for a password.",
  next: { kind: "move", intent: "Type the password", effects: [], move: { name: "type", text: "secret", mark: 3, enter: false } },
};

const pressing: NextMove = { seen: "A box is open.", next: { kind: "move", intent: "Go to the next field", effects: [], move: { name: "key", key: "tab" } } };

const waiting: NextMove = { seen: "The page is loading.", next: { kind: "move", intent: "Wait for the page", effects: [], move: { name: "pause", seconds: 1 } } };

const longWait: NextMove = { seen: "The page is loading.", next: { kind: "move", intent: "Wait for the page", effects: [], move: { name: "pause", seconds: 10 } } };

const junk = { type: "failed", reason: "invalid_output", detail: "The model did not give a usable answer.", usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } } as const;

const finished: NextMove = { seen: "The list is in Notepad.", next: { kind: "done", answer: "Your shopping list is in Notepad." } };

beforeAll(async () => {
  environment = await createEnvironment();
  gateway = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { retryMs: 10 } });
  gateway.brain.script = handToLoop;
});

afterEach(() => {
  gateway.brain.mover = movesWith([finished]);
  gateway.brain.script = handToLoop;
  gateway.brain.hearing = () => ({ type: "failed", reason: "not_configured", detail: "No judgement was scripted." });
  for (const device of opened.splice(0)) {
    device.close();
  }
});

afterAll(async () => {
  await gateway?.stop();
  await destroyEnvironment(environment);
});

async function account(screen: Screen = notepad, lookAfter = false): Promise<{ readonly here: DeviceSession; readonly near: ActingDevice }> {
  accounts += 1;
  const here = await signUpOverHttp(gateway.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
  const response = await call(gateway.base, "PUT", "/v1/devices/current/capabilities", {
    token: here.device_token,
    body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } },
  });
  expect(response.status).toBe(200);
  const near = await actingDevice(gateway.base, here, { screen, lookAfter });
  opened.push(near);
  return { here, near };
}

async function say(session: DeviceSession, text: string): Promise<string> {
  const response = await call(gateway.base, "POST", "/v1/messages", { token: session.device_token, body: { text } });
  expect(response.status).toBe(202);
  return ((await response.json()) as { request_id: string }).request_id;
}

function venom(kind: MessageEvent["message"]["kind"], starts: string) {
  return (event: GatewayEvent): event is MessageEvent =>
    event.type === "message" && event.message.speaker === "venom" && event.message.kind === kind && event.message.text.startsWith(starts);
}

function answered(requestId: string) {
  return (event: GatewayEvent): event is MessageEvent => event.type === "message" && event.message.speaker === "venom" && event.request_id === requestId;
}

function blockers(events: readonly GatewayEvent[]) {
  return events.flatMap((event) => (event.type === "blocker" ? [event.blocker] : []));
}

async function reload(session: DeviceSession, taskId: string): Promise<{ readonly status: number; readonly blocker: unknown }> {
  const response = await call(gateway.base, "POST", `/v1/tasks/${taskId}/blocker/reload`, { token: session.device_token });
  return { status: response.status, blocker: response.status === 200 ? ((await response.json()) as { blocker: unknown }).blocker : undefined };
}

async function resume(session: DeviceSession, taskId: string): Promise<number> {
  return (await call(gateway.base, "POST", `/v1/tasks/${taskId}/blocker/resume`, { token: session.device_token })).status;
}

function goal(status: Task["status"]) {
  return (event: GatewayEvent): event is TaskEvent => event.type === "task" && event.task.kind === "goal" && event.task.status === status;
}

function moved(status: TaskMove["status"]) {
  return (event: GatewayEvent): event is MoveEvent => event.type === "move" && event.move.status === status;
}

function once(choices: readonly NextMove[], hold: Promise<void>): MoveScript {
  const script = movesWith(choices);
  let first = true;
  return async (request) => {
    if (first) {
      first = false;
      await hold;
    }
    return script(request);
  };
}

describe("Definition of done 1: a goal is reached one move at a time", () => {
  it("starts at once, looks, moves, looks again, and says Done with the moves counted", async () => {
    gateway.brain.mover = movesWith([opening, typing, finished]);
    const { here, near } = await account();
    await say(here, "Open Notepad and write a shopping list with milk, bread and eggs");

    const started = (await near.until(venom("report", "On it, buddy."))) as MessageEvent;
    expect(started.message.task_id).not.toBeNull();
    const done = (await near.until(venom("report", "Done."))) as MessageEvent;
    expect(done.message.text).toBe('Done. Your shopping list is in Notepad. (2 moves on "Open Notepad and write a shopping list with milk, bread and eggs".)');
    const completed = (await near.until(goal("completed"))) as TaskEvent;
    expect(completed.task).toMatchObject({ moves: 2, plan: [], result: "Done. Your shopping list is in Notepad." });

    expect(near.looks).toHaveLength(3);
    expect(near.moves.map((command) => [command.move.name, command.confirmed])).toEqual([["open", false], ["type", false]]);
    expect(gateway.brain.moves.slice(-3).map((request) => request.moves.map((past) => `${past.intent}: ${past.outcome}`))).toEqual([
      [],
      ["Open Notepad: done"],
      ["Open Notepad: done", "Type the shopping list into the text editor: done"],
    ]);
    expect(gateway.brain.moves.slice(-3).map((request) => request.order)).toEqual(gateway.brain.moves.slice(-3).map((request) => engines[request.engine].models));
    const reports = near.events.filter(venom("report", "")).map((event) => event.message.text);
    expect(reports).toEqual([started.message.text, done.message.text]);
    const listed = await call(gateway.base, "GET", `/v1/tasks/${completed.task.id}/moves`, { token: here.device_token });
    expect(listed.status).toBe(200);
    expect(TaskMoves.parse(await listed.json()).moves.map((move) => [move.number, move.intent, move.status, move.detail])).toEqual([
      [1, "Open Notepad", "done", "Did open."],
      [2, "Type the shopping list into the text editor", "done", "Did type."],
    ]);
    const pictures = near.events.filter((event): event is MoveEvent => event.type === "move" && event.picture !== null);
    expect(pictures.length).toBeGreaterThanOrEqual(2);
  });
});

describe("one trip per move: the look comes back with the move", () => {
  it("thinks from the look the computer sent with each move, and asks for a look only at the start", async () => {
    gateway.brain.mover = movesWith([opening, typing, finished]);
    const before = gateway.brain.moves.length;
    const { here, near } = await account(notepad, true);
    await say(here, "Open Notepad and write a shopping list with milk, bread and eggs");

    const completed = (await near.until(goal("completed"))) as TaskEvent;
    expect(completed.task).toMatchObject({ moves: 2, result: "Done. Your shopping list is in Notepad." });
    expect(near.looks).toHaveLength(1);
    expect(near.moves.map((command) => command.move.name)).toEqual(["open", "type"]);
    expect(gateway.brain.moves.length - before).toBe(3);
  });
});

describe("Done needs proof", () => {
  it("looks again when the brain says done before a single move, and then does the job", async () => {
    gateway.brain.mover = movesWith([finished, typing, finished]);
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect(ended.task.moves).toBe(1);
    expect(near.looks).toHaveLength(3);
    expect(gateway.brain.moves.slice(-3).map((request) => request.doubted)).toEqual([null, "Your shopping list is in Notepad.", "Your shopping list is in Notepad."]);
  });

  it("believes it the second time, when the answer really is on the screen", async () => {
    gateway.brain.mover = movesWith([finished]);
    const { here, near } = await account();
    await say(here, "What is in my Notepad?");
    expect(((await near.until(goal("completed"))) as TaskEvent).task.moves).toBe(0);
    expect(near.looks).toHaveLength(2);
  });
});

describe("Direct start", () => {
  const notepadStart = { name: "open" as const, app: "Notepad", open: null, profile: null, window: null };

  it("makes the first move her words already name without asking the brain, then thinks as usual", async () => {
    gateway.brain.script = handToLoopStarting(notepadStart);
    gateway.brain.mover = movesWith([typing, finished]);
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "Open Notepad and write a shopping list with milk, bread and eggs");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["open", "type"]);
    expect(gateway.brain.moves.length - before).toBe(2);
    expect(gateway.brain.moves.at(-2)?.moves.map((past) => `${past.intent}: ${past.outcome}`)).toEqual(["Open Notepad: done"]);
  });

  it("reads the page her words name before it looks at the screen or asks the brain", async () => {
    gateway.brain.script = handToLoopReading("https://www.python.org/downloads/");
    gateway.brain.mover = movesWith([finished]);
    const looksAtMove: number[] = [];
    const { here, near } = await account({ look: notepad.look, move: () => (looksAtMove.push(near.looks.length), { outcome: "done", detail: "Read the web page python.org." }) });
    const before = gateway.brain.moves.length;
    await say(here, "find the latest Python 3 version on python.org");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move)).toEqual([{ name: "read", file: "https://www.python.org/downloads/" }]);
    expect(looksAtMove).toEqual([0]);
    expect(gateway.brain.moves.slice(before).map((asked) => asked.moves.map((past) => `${past.intent}: ${past.outcome}`))).toEqual([["Read python.org: done"]]);
  });

  it("leaves the first move to the brain when that app is already open, so it can reuse the window", async () => {
    gateway.brain.script = handToLoopStarting(notepadStart);
    gateway.brain.mover = movesWith([typing, finished]);
    const open: Screen = { look: (count) => Observation.parse({ ...notepad.look(count), open: [{ number: 1, app: "notepad", title: "Untitled - Notepad" }] }) };
    const { here, near } = await account(open);
    const before = gateway.brain.moves.length;
    await say(here, "Open Notepad and write a shopping list with milk, bread and eggs");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["type"]);
    expect(gateway.brain.moves.length - before).toBe(2);
  });
});

describe("Step by step: she leads, one instruction at a time", () => {
  const chrome = { name: "open" as const, app: "Chrome", open: null, profile: null, window: null };

  it("opens what she named and is done without asking the brain, in few words", async () => {
    gateway.brain.script = handToLoopDirect(chrome, true);
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "open chrome");

    const ended = (await near.until(goal("completed"))) as TaskEvent;
    await near.until(venom("report", "Chrome is open now."));
    expect(ended.task).toMatchObject({ direct: true, moves: 1, result: "Done. Chrome is open now." });
    expect(near.moves.map((command) => command.move.name)).toEqual(["open"]);
    expect(gateway.brain.moves.length).toBe(before);
    expect(near.events.filter(venom("report", "")).map((event) => event.message.text)).toEqual(["On it.", "Chrome is open now."]);
  });

  it("knows whether she spoke or typed, so the head comes only for her voice", async () => {
    gateway.brain.script = handToLoopDirect(chrome, true);
    const { here, near } = await account();
    await say(here, "open chrome");
    expect(((await near.until(goal("completed"))) as TaskEvent).task.spoken).toBe(false);
    const heard = await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "open chrome again", spoken: true } });
    expect(heard.status).toBe(202);
    const spoken = (await near.until((event): event is TaskEvent => event.type === "task" && event.task.spoken && event.task.status === "completed")) as TaskEvent;
    expect(spoken.task.request_text).toBe("open chrome again");
  });

  it("gives the brain her last instructions, so the next one can say it or the second one, and never saves them as how-tos", async () => {
    gateway.brain.script = handToLoopDirect(chrome, true);
    const { here, near } = await account();
    await say(here, "open chrome");
    await near.until(venom("report", "Chrome is open now."));
    gateway.brain.script = handToLoopDirect();
    gateway.brain.mover = movesWith([finished]);
    await say(here, "now the second one");

    await near.until(venom("report", "Your shopping list is in Notepad."));
    expect(gateway.brain.moves.at(-1)).toMatchObject({ direct: true, goal: "now the second one", recent: [{ goal: "open chrome", result: "Done. Chrome is open now.", did: ["Open Chrome"] }] });
    expect(near.events.filter((event) => event.type === "howto")).toEqual([]);
  });

  it("thinks again instead of saying done when the screen did not react to the instruction", async () => {
    const pressing: NextMove = { seen: "A page is open.", next: { kind: "move", intent: "Show the desktop", effects: [], move: { name: "key", key: "win+d" }, finish: "The desktop is showing." } };
    gateway.brain.script = handToLoopDirect();
    gateway.brain.mover = movesWith([pressing, finished]);
    const frozen: Screen = { look: (count) => Observation.parse({ ...notepad.look(count), changed: count > 1 ? [nothingChanged] : null }) };
    const { here, near } = await account(frozen);
    const before = gateway.brain.moves.length;
    await say(here, "go to the desktop");

    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect(ended.task.result).toBe("Done. Your shopping list is in Notepad.");
    expect(gateway.brain.moves.length - before).toBe(2);
  });
});

describe("Smart waiting", () => {
  it("looks again by itself while the screen is still moving, and asks the brain only once it settles", async () => {
    gateway.brain.mover = movesWith([opening, typing, finished]);
    const moving: Screen = { look: (count) => Observation.parse({ ...notepad.look(count), calm: count !== 2 && count !== 3 }) };
    const { here, near } = await account(moving);
    const before = gateway.brain.moves.length;
    await say(here, "Open Notepad and write a shopping list with milk, bread and eggs");

    await near.until(goal("completed"));
    expect(near.looks).toHaveLength(4);
    expect(gateway.brain.moves.length - before).toBe(3);
  });

  describe("thinking ahead while the screen still moves", () => {
    const other = { ...notepad.look(1), window: "Save as - Notepad", marks: [{ id: 1, kind: "box" as const, name: "File name", editable: true, password: false, box: { x: 400, y: 300, width: 300, height: 30 } }] };
    const spentOn = async (taskId: string) => (await environment.owner<{ model: string }[]>`select model from power_ledger where task_id = ${taskId} and model = 'scripted-eyes'`).length;

    it("starts thinking on the first picture, while the computer is still looking", async () => {
      const order: string[] = [];
      const script = movesWith([typing, finished]);
      gateway.brain.mover = (request) => {
        order.push("think");
        return script(request);
      };
      const moving: Screen = {
        look: (count) => {
          order.push("look");
          return Observation.parse({ ...notepad.look(count), calm: count !== 1 });
        },
      };
      const { here, near } = await account(moving);
      await say(here, "Write a shopping list in Notepad");
      await near.until(goal("completed"));
      expect(order).toEqual(["look", "think", "look", "look", "think"]);
      expect(near.moves.map((command) => command.move.name)).toEqual(["type"]);
    });

    it("throws a prepared move away when the screen became another one, thinks again, and still counts what it cost", async () => {
      gateway.brain.mover = movesWith([typing, finished]);
      const moving: Screen = { look: (count) => Observation.parse(count === 1 ? { ...notepad.look(count), calm: false } : other) };
      const { here, near } = await account(moving);
      const before = gateway.brain.moves.length;
      await say(here, "Write a shopping list in Notepad");
      const ended = (await near.until(goal("completed"))) as TaskEvent;
      expect(near.moves).toHaveLength(0);
      expect(gateway.brain.moves.slice(before).map(({ observation }) => observation.window)).toEqual([notepad.look(1)?.window, other.window, other.window]);
      await vi.waitFor(async () => expect(await spentOn(ended.task.id)).toBe(3));
    });

    it("stops preparing thoughts for the job after two that did not fit", async () => {
      gateway.brain.mover = movesWith([typing, pressing, typing, pressing, finished]);
      const moving: Screen = { look: (count) => Observation.parse(count % 2 === 1 ? { ...notepad.look(count), calm: false } : other) };
      const { here, near } = await account(moving);
      const before = gateway.brain.moves.length;
      await say(here, "Write a shopping list in Notepad");
      await near.until(goal("completed"));
      const asked = gateway.brain.moves.slice(before).map(({ observation }) => observation.calm);
      expect(asked).toEqual([false, true, false, true, true]);
    });
  });

  it("keeps what a command printed and a file it read for the brain while it waits for the screen to settle", async () => {
    const running: NextMove = { seen: "The desktop is showing.", next: { kind: "move", intent: "Find what uses port 36000", effects: [], move: { name: "run", command: "Get-NetTCPConnection -LocalPort 36000" } } };
    gateway.brain.mover = movesWith([running, finished]);
    const ran = { command: "Get-NetTCPConnection -LocalPort 36000", output: "Nothing is listening on port 36000", code: 0, cut: false };
    const reading = { file: "C:\\Users\\her\\Downloads\\ports.txt", text: "36000: none", cut: false };
    const busy: Screen = { look: (count) => Observation.parse({ ...notepad.look(count), ...(count === 2 ? { calm: false, ran, reading } : { calm: true }) }) };
    const { here, near } = await account(busy, true);
    const before = gateway.brain.moves.length;
    await say(here, "can you find the task run on port 36000");

    await near.until(goal("completed"));
    expect(near.looks).toHaveLength(2);
    const asked = gateway.brain.moves.slice(before);
    expect(asked).toHaveLength(2);
    expect([asked[1]?.observation.ran, asked[1]?.observation.reading]).toEqual([ran, reading]);
  });

  it("stops looking again after two extra looks and lets the brain see the moving screen", async () => {
    gateway.brain.mover = movesWith([opening, typing, finished]);
    const restless: Screen = { look: (count) => Observation.parse({ ...notepad.look(count), calm: count === 1 }) };
    const { here, near } = await account(restless);
    const before = gateway.brain.moves.length;
    await say(here, "Open Notepad and write a shopping list with milk, bread and eggs");

    await near.until(goal("completed"));
    expect(near.looks).toHaveLength(6);
    expect(gateway.brain.moves.length - before).toBe(3);
  });
});

describe("Done always ends in a real sentence", () => {
  it("says what it finished when the model's answer is too short", async () => {
    gateway.brain.mover = movesWith([{ seen: "Bing shows the weather.", next: { kind: "done", answer: "I." } }]);
    const { here, near } = await account();
    await say(here, "use bing instead of google");
    const done = (await near.until(venom("report", "Done."))) as MessageEvent;
    expect(done.message.text).toBe('Done. I finished "use bing instead of google". (0 moves on "use bing instead of google".)');
    expect(((await near.until(goal("completed"))) as TaskEvent).task.result).toBe('Done. I finished "use bing instead of google".');
  });

  it("keeps a short answer such as a port number, naming the job it answers", async () => {
    gateway.brain.mover = movesWith([{ seen: "PowerShell printed the MySQL port.", title: "MySQL port check", next: { kind: "done", answer: "3306" } }]);
    const { here, near } = await account();
    await say(here, "check the port that mysql runs on");
    const done = (await near.until(venom("report", "Done."))) as MessageEvent;
    expect(done.message.text).toBe('Done. MySQL port check: 3306. (0 moves on "MySQL port check".)');
  });
});

describe("thinking power is checked kindly before VENOM says On it", () => {
  it("records what each move of a job used under that job, so What I spent can show it", async () => {
    gateway.brain.mover = movesWith([finished]);
    const { here, near } = await account();
    await say(here, "Write hello in Notepad");
    const ended = (await near.until(goal("completed"))) as TaskEvent;

    const history = PowerHistory.parse(await (await call(gateway.base, "GET", "/v1/power/history", { token: here.device_token })).json());
    expect(history.items.find((item) => item.kind === "job")).toMatchObject({ title: ended.task.title ?? ended.task.request_text, engine: "dove", units: 0 });
    expect(history.items.find((item) => item.kind === "job")?.answers).toBeGreaterThan(0);
  });
  it("explains the used up free answers and starts nothing", async () => {
    const tight = await startGateway(environment, { commandGraceMs: 2000, freeDailyAnswers: 1, loopLimits: { retryMs: 10 } });
    tight.brain.script = handToLoop;
    accounts += 1;
    const here = await signUpOverHttp(tight.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    await call(tight.base, "PUT", "/v1/devices/current/capabilities", {
      token: here.device_token,
      body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } },
    });
    const near = await actingDevice(tight.base, here, { screen: notepad });
    try {
      await call(tight.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Open Notepad" } });
      const told = (await near.until(venom("text", "Ooh, I have used all 1 of today's free answers with Dove, buddy."))) as MessageEvent;
      expect(told.message.task_id).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(near.events.some((event) => event.type === "task")).toBe(false);
      expect(near.looks).toHaveLength(0);
    } finally {
      near.close();
      await tight.stop();
    }
  });
});

describe("gentle when the connection drops", () => {
  it("holds the job when the computer drops off, and carries on by itself when it is back", async () => {
    gateway.brain.mover = movesWith([longWait, finished]);
    const { here, near } = await account();
    const there = await attachOverHttp(gateway.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    const watch = await actingDevice(gateway.base, there);
    opened.push(watch);
    await say(here, "Wait for the slow page");
    await near.until(() => near.moves.length === 1);
    near.close();
    const lost = (await watch.until(venom("report", "Ooh, I lost the connection to"))) as MessageEvent;
    expect(lost.message.text).toContain("I am holding the job and will pick it up by myself as soon as it is back.");
    await watch.until(goal("awaiting_confirmation"));
    const again = await actingDevice(gateway.base, here, { screen: notepad, keys: near.keys });
    opened.push(again);
    const back = (await watch.until(venom("report", `${here.device.name} is back.`))) as MessageEvent;
    expect(back.message.text).toBe(`${here.device.name} is back. I am looking at the screen again and carrying on.`);
    const completed = (await watch.until(goal("completed"))) as TaskEvent;
    expect(completed.task.result).toBe("Done. Your shopping list is in Notepad.");
    expect(again.looks.length).toBeGreaterThanOrEqual(1);
    expect(watch.events.filter(venom("report", "That did not work."))).toEqual([]);
  }, drillMs);

  it("starts the job on the computer in use even while its link is reconnecting, and carries on when it is back", async () => {
    gateway.brain.mover = movesWith([typing, finished]);
    const { here, near } = await account();
    const chosen = await call(gateway.base, "POST", `/v1/devices/${here.device.id}/use`, { token: here.device_token });
    expect(chosen.status).toBe(200);
    const there = await attachOverHttp(gateway.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    const watch = await actingDevice(gateway.base, there);
    opened.push(watch);
    near.close();
    await say(there, "Write a shopping list in Notepad");
    await watch.until(venom("report", "Ooh, I lost the connection to"));
    expect(watch.events.filter((event) => event.type === "message" && event.message.kind === "plan")).toEqual([]);
    const again = await actingDevice(gateway.base, here, { screen: notepad, keys: near.keys });
    opened.push(again);
    await watch.until(goal("completed"));
    expect(again.moves).toHaveLength(1);
  }, drillMs);

  it("holds the job on a blocker until she clicks Reload and then Resume, and never carries on by itself", async () => {
    let down = true;
    const script = movesWith([typing, finished]);
    gateway.brain.mover = (request) => (down ? { type: "failed", reason: "unavailable", detail: "The model service could not be reached.", usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } } : script(request));
    gateway.brain.doctored = "unreachable";
    const diagnosed = gateway.brain.diagnosed;
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const lost = (await near.until(venom("report", "Ooh, I cannot reach my thinking right now, buddy"))) as MessageEvent;
    const taskId = lost.message.task_id ?? "";
    await near.until((event) => event.type === "blocker" && event.blocker !== null);
    expect(await reload(here, taskId)).toEqual({ status: 200, blocker: { kind: "brain", task_id: taskId, balance: null } });
    down = false;
    gateway.brain.doctored = { blocker: "models", balance: null };
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(near.events.some(goal("completed"))).toBe(false);
    expect(near.moves).toHaveLength(0);
    expect(await reload(here, taskId)).toEqual({ status: 200, blocker: null });
    expect(await resume(here, taskId)).toBe(204);
    await near.until(venom("report", "I can think again."));
    await near.until(goal("completed"));
    expect(near.events.filter(venom("report", "Ooh, I cannot reach my thinking"))).toHaveLength(1);
    expect(near.moves).toHaveLength(1);
    expect(blockers(near.events)).toEqual([{ kind: "brain", task_id: taskId, balance: null }, null]);
    expect(gateway.brain.diagnosed - diagnosed).toBe(3);
    expect(await resume(here, taskId)).toBe(404);
    expect((await reload(here, taskId)).status).toBe(404);
  }, drillMs);

  it("says the thinking models were slow, not the network, when every model took too long, and carries on", async () => {
    let calls = 0;
    const script = movesWith([typing, finished]);
    gateway.brain.mover = (request) => {
      calls += 1;
      return calls <= 1 ? { type: "failed", reason: "timeout", detail: "The model took too long to answer.", usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } } : script(request);
    };
    const { here, near } = await account();
    await say(here, "Write a packing list in Notepad");
    await near.until(venom("report", "My thinking models were too slow or answered badly just now, buddy. Your network is fine."));
    await near.until(goal("completed"));
    expect(near.events.some(venom("report", "Ooh, I cannot reach my thinking"))).toBe(false);
  }, drillMs);

  it("says the thinking models are busy, not her network or credit, when OpenRouter asks to wait, and carries on", async () => {
    let calls = 0;
    const script = movesWith([typing, finished]);
    gateway.brain.mover = (request) => {
      calls += 1;
      return calls <= 1 ? { type: "failed", reason: "rate_limited", detail: "The models are busy with other requests right now.", usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } } : script(request);
    };
    const { here, near } = await account();
    await say(here, "Write a packing list in Notepad");
    await near.until(venom("report", "My thinking models are busy with other requests for a moment, buddy. Your network and your credit are fine."));
    await near.until(goal("completed"));
    expect(near.events.some(venom("report", "Ooh, I cannot reach my thinking"))).toBe(false);
    expect(blockers(near.events)).toEqual([]);
  }, drillMs);

  it("pauses with my brain isn't thinking well when every answer is junk, and switches to a stronger engine when she picks it", async () => {
    let calls = 0;
    const script = movesWith([typing, finished]);
    gateway.brain.mover = (request) => {
      calls += 1;
      return calls <= 3 ? junk : script(request);
    };
    const { here, near } = await account();
    await gateway.power.grant({ email: `goals-${accounts}@venom.test`, units: 1000, note: "Test grant" });
    await say(here, "Write a shopping list in Notepad");
    const stuck = (await near.until((event) => event.type === "task" && event.task.asking?.stuck != null)) as TaskEvent;
    expect(stuck.task.status).toBe("awaiting_confirmation");
    expect(stuck.task.asking).toEqual({
      question: "Oh buddy, my brain isn't thinking well on Dove right now. Your job is safe: I paused it right where it was. Turbo thinks harder; want me to switch and carry on?",
      choices: ["Switch to Turbo and carry on", "Keep trying"],
      stuck: { reason: "struggling", engine: { id: "dove", name: "Dove", level: "simple" }, stronger: { id: "turbo", name: "Turbo", level: "everyday" } },
      pause: null,
    });
    await say(here, "Switch to Turbo and carry on");
    await near.until(venom("report", "Switched to Turbo. Carrying on from where I stopped, buddy."));
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.engine).toBe("turbo");
    expect(gateway.brain.moves.at(-1)?.guidance).toEqual([]);
    expect(near.moves).toHaveLength(1);
  }, drillMs);

  it("offers only to keep trying when nothing stronger can help, and carries on with the same engine", async () => {
    let calls = 0;
    const script = movesWith([typing, finished]);
    gateway.brain.mover = (request) => {
      calls += 1;
      return calls <= 3 ? junk : script(request);
    };
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const stuck = (await near.until((event) => event.type === "task" && event.task.asking?.stuck != null)) as TaskEvent;
    expect(stuck.task.asking?.choices).toEqual(["Keep trying"]);
    expect(stuck.task.asking?.stuck?.stronger).toBeNull();
    await say(here, "Keep trying");
    await near.until(venom("report", "Okay, trying again from where I stopped."));
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.engine).toBe("dove");
    expect(near.moves).toHaveLength(1);
  }, drillMs);

  it("asks before a big job when a stronger engine can do it, and starts on Turbo when she picks it", async () => {
    gateway.brain.script = handToLoopAt("everyday");
    gateway.brain.mover = movesWith([typing, finished]);
    const { here, near } = await account();
    await gateway.power.grant({ email: `goals-${accounts}@venom.test`, units: 1000, note: "Test grant" });
    await say(here, "open chrome with slasher and download postgresql");
    const asked = (await near.until((event) => event.type === "task" && event.task.asking?.stuck != null)) as TaskEvent;
    expect(asked.task.asking).toEqual({
      question: "This one's a big job for Dove, buddy. Turbo thinks harder; want me to switch before I start?",
      choices: ["Switch to Turbo and start", "Try anyway with Dove"],
      stuck: { reason: "big_job", engine: { id: "dove", name: "Dove", level: "simple" }, stronger: { id: "turbo", name: "Turbo", level: "everyday" } },
      pause: null,
    });
    expect(near.looks).toHaveLength(0);
    await say(here, "Switch to Turbo and start");
    await near.until(venom("report", "Switched to Turbo. Starting now, buddy."));
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.engine).toBe("turbo");
    expect(near.moves).toHaveLength(1);
  }, drillMs);

  it("tries a big job on the chosen engine when she says try anyway, and never asks when nothing stronger can help", async () => {
    gateway.brain.script = handToLoopAt("advanced");
    gateway.brain.mover = movesWith([typing, finished]);
    const { here, near } = await account();
    await gateway.power.grant({ email: `goals-${accounts}@venom.test`, units: 1000, note: "Test grant" });
    await say(here, "install postgresql and set up a database");
    const asked = (await near.until((event) => event.type === "task" && event.task.asking?.stuck != null)) as TaskEvent;
    expect(asked.task.asking?.stuck?.stronger?.id).toBe("oracle");
    await say(here, "Try anyway with Dove");
    await near.until(venom("report", "Okay, trying it with Dove."));
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.engine).toBe("dove");

    const poor = await account();
    await say(poor.here, "open chrome and download postgresql");
    const done = (await poor.near.until(goal("completed"))) as TaskEvent;
    expect(done.task.asking).toBeNull();
    expect(poor.near.events.some((event) => event.type === "task" && event.task.asking?.stuck != null)).toBe(false);
  }, drillMs);

  it("holds the job when the model account is out of credit, and carries on once she adds credit and clicks Resume", async () => {
    let unpaid = true;
    const script = movesWith([typing, finished]);
    gateway.brain.doctored = { blocker: "credit", balance: 0.12 };
    gateway.brain.mover = (request) => (unpaid ? { type: "failed", reason: "refused", detail: "Ooh, I am out of thinking power for now, buddy: VENOM's model account has run out of credit and needs more before I can carry on.", usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } } : script(request));
    const { here, near } = await account();
    await say(here, "Open Notepad");
    const paused = (await near.until(venom("report", "Ooh, I am out of thinking power for now, buddy"))) as MessageEvent;
    const taskId = paused.message.task_id ?? "";
    await near.until((event) => event.type === "blocker" && event.blocker !== null);
    expect(near.events.some(goal("failed"))).toBe(false);
    expect(blockers(near.events)).toEqual([{ kind: "credit", task_id: taskId, balance: 0.12 }]);
    expect(await reload(here, taskId)).toEqual({ status: 200, blocker: { kind: "credit", task_id: taskId, balance: 0.12 } });
    unpaid = false;
    gateway.brain.doctored = { blocker: "models", balance: null };
    expect(await reload(here, taskId)).toEqual({ status: 200, blocker: null });
    expect(await resume(here, taskId)).toBe(204);
    await near.until(goal("completed"));
    expect(blockers(near.events).at(-1)).toBeNull();
  }, drillMs);
});

describe("the device in use, and a locked computer", () => {
  async function lock(session: DeviceSession, locked: boolean, deviceId = session.device.id): Promise<number> {
    return (await call(gateway.base, "PUT", "/v1/devices/current/lock", { token: session.device_token, body: { device_id: deviceId, locked } })).status;
  }

  it("sends a new job to the computer in use, even when she asks from another one", async () => {
    gateway.brain.mover = movesWith([typing, finished]);
    const { here, near } = await account();
    const there = await attachOverHttp(gateway.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    const capable = await call(gateway.base, "PUT", "/v1/devices/current/capabilities", {
      token: there.device_token,
      body: { device_id: there.device.id, capabilities: { ...there.device.capabilities, screen_control: true } },
    });
    expect(capable.status).toBe(200);
    const far = await actingDevice(gateway.base, there, { screen: notepad });
    opened.push(far);

    const chosen = await call(gateway.base, "POST", `/v1/devices/${there.device.id}/use`, { token: here.device_token });
    expect(chosen.status).toBe(200);
    const listed = await near.until((event) => event.type === "devices" && event.devices.some((device) => device.id === there.device.id && device.in_use));
    expect(listed.type === "devices" && listed.devices.filter((device) => device.in_use)).toHaveLength(1);

    await say(here, "Write a shopping list in Notepad");
    await far.until(goal("completed"));
    expect(far.moves).toHaveLength(1);
    expect(near.moves).toEqual([]);
  });

  it("holds the job while the computer is locked, and carries on by itself once it is unlocked", async () => {
    gateway.brain.mover = movesWith([waiting, typing, finished]);
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    await near.until(() => near.moves.length === 1);
    expect(await lock(here, true)).toBe(204);
    const shown = await near.until((event) => event.type === "devices" && event.devices.some((device) => device.id === here.device.id && device.locked));
    expect(shown.type).toBe("devices");

    const held = (await near.until(venom("report", `Ooh, ${here.device.name} is locked, buddy.`))) as MessageEvent;
    expect(held.message.text).toBe(`Ooh, ${here.device.name} is locked, buddy. Unlock it and I will carry on by myself; I am holding the job until then.`);
    await near.until(goal("awaiting_confirmation"));
    expect(near.moves).toHaveLength(1);

    expect(await lock(here, false)).toBe(204);
    await near.until(venom("report", `${here.device.name} is unlocked.`));
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["pause", "type"]);
  }, drillMs);

  it("lets a device report only its own lock", async () => {
    const { here } = await account();
    expect(await lock(here, true, "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99")).toBe(403);
  });
});

describe("gentle when she takes the mouse or keyboard", () => {
  async function interrupt(session: DeviceSession, taskId: string): Promise<number> {
    return (await call(gateway.base, "POST", `/v1/tasks/${taskId}/interrupted`, { token: session.device_token })).status;
  }

  it("waits before its next move, asks kindly, and carries on after Continue", async () => {
    gateway.brain.mover = movesWith([waiting, typing, finished]);
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const started = (await near.until(goal("running"))) as TaskEvent;
    await near.until(() => near.moves.length === 1);
    expect(await interrupt(here, started.task.id)).toBe(204);

    const asked = (await near.until(venom("report", "Ooh, you go first, buddy."))) as MessageEvent;
    expect(asked.message.text).toBe("Ooh, you go first, buddy. I stopped and I'm waiting.");
    expect(asked.message.task_id).toBe(started.task.id);
    expect(asked.message.move_id).toBeNull();
    const held = (await near.until(goal("awaiting_confirmation"))) as TaskEvent;
    expect(held.task.asking).toEqual({ question: "Ooh, you go first, buddy. I stopped and I'm waiting.", choices: ["Leave it", "Go on now"], stuck: null, pause: "yours" });
    expect(near.moves).toHaveLength(1);

    const carry = await say(here, "continue");
    expect(((await near.until(answered(carry))) as MessageEvent).message.text).toBe("Okay, carrying on.");
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["pause", "type"]);
  });

  it("drops a thought about an old screen and looks again when another window comes to the front, at most twice per move", async () => {
    const strict = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { retryMs: 10, failuresInARow: 2 } });
    const usual = gateway;
    gateway = strict;
    strict.brain.script = handToLoop;
    strict.brain.mover = movesWith([typing, finished]);
    const brain: Brain = strict.brain;
    const { move } = brain;
    let held = 0;
    let letGo: () => void = () => undefined;
    brain.move = (request, signal) => {
      held += 1;
      if (held > 3) {
        return move(request, signal);
      }
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("dropped")), { once: true });
        letGo = () => resolve(move(request, signal));
      });
    };
    try {
      const { here, near } = await account();
      const other = await account();
      const stir = async (token: string, taskId: string) => (await call(strict.base, "POST", `/v1/tasks/${taskId}/stirred`, { token })).status;
      await say(here, "Write a shopping list in Notepad");
      const started = (await near.until(goal("running"))) as TaskEvent;
      await vi.waitFor(() => expect(held).toBe(1), { timeout: 5000 });
      expect(await stir(other.here.device_token, started.task.id)).toBe(404);
      const looks = near.looks.length;
      expect(await stir(here.device_token, started.task.id)).toBe(204);
      await vi.waitFor(() => expect(held).toBe(2), { timeout: 5000 });
      expect(near.looks).toHaveLength(looks + 1);
      expect(await stir(here.device_token, started.task.id)).toBe(204);
      await vi.waitFor(() => expect(held).toBe(3), { timeout: 5000 });
      expect(await stir(here.device_token, started.task.id)).toBe(204);
      letGo();
      await near.until(goal("completed"));
      expect(held).toBe(4);
      expect(near.looks.length).toBeGreaterThanOrEqual(looks + 2);
      expect(near.moves.map((command) => command.move.name)).toEqual(["type"]);
    } finally {
      gateway = usual;
      opened.splice(0).forEach((device) => device.close());
      await strict.stop();
    }
  }, drillMs);

  it("never counts what she does while VENOM is blocked, and carries on when she clicks Resume", async () => {
    let down = true;
    const script = movesWith([typing, finished]);
    gateway.brain.doctored = "unreachable";
    gateway.brain.mover = async (request) => {
      if (down) {
        throw new BrainError("malformed", { cause: new Error("the brain stopped in the middle of its answer") });
      }
      return script(request);
    };
    const { here, near } = await account();
    await say(here, "Write a packing list in Notepad");
    const blocked = (await near.until((event) => event.type === "blocker" && event.blocker !== null)) as BlockerEvent;
    expect(blocked.blocker?.kind).toBe("brain");
    const taskId = blocked.blocker?.task_id ?? "";
    expect(await interrupt(here, taskId)).toBe(204);
    down = false;
    gateway.brain.doctored = { blocker: "models", balance: null };
    expect(await resume(here, taskId)).toBe(204);

    await near.until(goal("completed"));
    expect(near.events.some(venom("report", "Ooh, you go first, buddy."))).toBe(false);
    expect(blockers(near.events).at(-1)).toBeNull();
    gateway.brain.doctored = { blocker: "models", balance: null };
  });

  async function calmly(test: (calm: RunningGateway, here: DeviceSession, near: ActingDevice, touch: (taskId: string) => Promise<number>) => Promise<void>): Promise<void> {
    const calm = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { retryMs: 10, quietMs: 600, countdownMs: 600 } });
    calm.brain.script = handToLoop;
    calm.brain.mover = movesWith([waiting, typing, finished]);
    accounts += 1;
    const here = await signUpOverHttp(calm.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    await call(calm.base, "PUT", "/v1/devices/current/capabilities", {
      token: here.device_token,
      body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } },
    });
    const near = await actingDevice(calm.base, here, { screen: notepad, speed: 20 });
    const touch = async (taskId: string) => (await call(calm.base, "POST", `/v1/tasks/${taskId}/interrupted`, { token: here.device_token })).status;
    try {
      await test(calm, here, near, touch);
    } finally {
      near.close();
      await calm.stop();
    }
  }

  async function touchedWhileWorking(base: string, here: DeviceSession, near: ActingDevice, touch: (taskId: string) => Promise<number>): Promise<TaskEvent> {
    await call(base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Write a shopping list in Notepad" } });
    const started = (await near.until(goal("running"))) as TaskEvent;
    await near.until(() => near.moves.length === 1);
    expect(await touch(started.task.id)).toBe(204);
    await near.until(venom("report", "Ooh, you go first, buddy."));
    return started;
  }

  it("says it will carry on once she leaves the mouse and keyboard alone, counts down, and carries on when she says nothing", async () => {
    await calmly(async (calm, here, near, touch) => {
      const started = await touchedWhileWorking(calm.base, here, near, touch);
      const asked = Date.now();
      for (let touches = 0; touches < 4; touches += 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(await touch(started.task.id)).toBe(204);
      }
      const soon = (await near.until((event) => event.type === "task" && event.task.asking?.pause === "soon")) as TaskEvent;
      expect(Date.now() - asked).toBeGreaterThanOrEqual(1500);
      expect(soon.task.asking).toMatchObject({ question: "I'm going to carry on, buddy.", choices: ["Wait", "Go on"] });
      expect(near.moves).toHaveLength(1);
      await near.until(venom("report", "You are done, so I am carrying on."));
      await near.until(goal("completed"));
      expect(near.moves.map((command) => command.move.name)).toEqual(["pause", "type"]);
    });
  }, drillMs);

  it("goes back to waiting when she touches the mouse during the countdown", async () => {
    await calmly(async (calm, here, near, touch) => {
      const started = await touchedWhileWorking(calm.base, here, near, touch);
      await near.until((event) => event.type === "task" && event.task.asking?.pause === "soon");
      expect(await touch(started.task.id)).toBe(204);
      await near.until((event) => event.type === "task" && event.task.asking?.pause === "yours" && near.events.some((seen) => seen.type === "task" && seen.task.asking?.pause === "soon"));
      await near.until(() => near.events.filter(venom("report", "Ooh, you go first, buddy.")).length === 2);
      expect(near.moves).toHaveLength(1);
      await near.until(goal("completed"));
    });
  }, drillMs);

  it("waits with no timer after Wait, and carries on only after Go on", async () => {
    await calmly(async (calm, here, near, touch) => {
      await touchedWhileWorking(calm.base, here, near, touch);
      await near.until((event) => event.type === "task" && event.task.asking?.pause === "soon");
      const waited = ((await (await call(calm.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Wait" } })).json()) as { request_id: string }).request_id;
      expect(((await near.until(answered(waited))) as MessageEvent).message.text).toBe("Okay, I'll wait until you say go.");
      const held = (await near.until((event) => event.type === "task" && event.task.asking?.pause === "held")) as TaskEvent;
      expect(held.task.asking?.choices).toEqual(["Leave it", "Go on"]);
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect(near.moves).toHaveLength(1);
      expect(calm.brain.judged).toEqual([]);
      await call(calm.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Go on" } });
      await near.until(goal("completed"));
      expect(near.moves.map((command) => command.move.name)).toEqual(["pause", "type"]);
    });
  }, drillMs);

  it("stops kindly after Leave it, and nothing more is done", async () => {
    gateway.brain.mover = movesWith([waiting, typing, finished]);
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const started = (await near.until(goal("running"))) as TaskEvent;
    await near.until(() => near.moves.length === 1);
    await interrupt(here, started.task.id);
    await near.until(venom("report", "Ooh, you go first, buddy."));

    const leave = await say(here, "leave it");
    expect(((await near.until(answered(leave))) as MessageEvent).message.text).toBe('Okay, I stopped working on "Write a shopping list in Notepad" there.');
    await near.until(goal("cancelled"));
    expect(near.moves).toHaveLength(1);
  });

  it("stops when she says so in her own words, judged by the model, and says what it heard", async () => {
    gateway.brain.mover = movesWith([waiting, typing, finished]);
    gateway.brain.hearing = hearAs("stop");
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const started = (await near.until(goal("running"))) as TaskEvent;
    await near.until(() => near.moves.length === 1);
    await interrupt(here, started.task.id);
    await near.until(venom("report", "Ooh, you go first, buddy."));

    const leave = await say(here, "leave the task");
    expect(((await near.until(answered(leave))) as MessageEvent).message.text).toBe("Okay, stopping everything now.");
    await near.until((event) => event.type === "task" && event.task.id === started.task.id && ["cancelled", "stopped"].includes(event.task.status));
    expect(near.moves).toHaveLength(1);
    expect(gateway.brain.judged.at(-1)).toMatchObject({ text: "leave the task", question: youFirstWords });
  });

  it("lets the model read her words as a reply to what VENOM last said in the job", async () => {
    gateway.brain.mover = movesWith([waiting, typing, finished]);
    gateway.brain.hearing = hearAs("carry_on");
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    await near.until(goal("running"));
    await near.until(() => near.moves.length === 1);

    await say(here, "you can go now");
    await near.until(goal("completed"));
    expect(gateway.brain.judged.at(-1)).toMatchObject({ text: "you can go now", question: expect.stringContaining("On it, buddy.") });
  });

  it("carries on when the model hears her words as go on", async () => {
    gateway.brain.mover = movesWith([waiting, typing, finished]);
    gateway.brain.hearing = hearAs("carry_on");
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad");
    const started = (await near.until(goal("running"))) as TaskEvent;
    await near.until(() => near.moves.length === 1);
    await interrupt(here, started.task.id);
    await near.until(venom("report", "Ooh, you go first, buddy."));

    await say(here, "alright you can keep at it now");
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["pause", "type"]);
  });

  it("switches engine when she names one during a job, says so, and never passes the name on as guidance", async () => {
    let release = () => {};
    gateway.brain.mover = once([waiting, finished], new Promise<void>((resolve) => (release = resolve)));
    gateway.brain.hearing = hearAs("engine", "sparrow");
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "Find the search box");
    await near.until(goal("running"));
    while (gateway.brain.moves.length === before) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const asked = gateway.brain.moves.length;
    const switching = await say(here, "switch to sparrow");
    expect(((await near.until(answered(switching))) as MessageEvent).message.text).toBe("Switched to Sparrow. Carrying on from where I stopped, buddy.");
    release();
    await near.until(goal("completed"));
    expect(gateway.brain.moves.slice(asked).map((request) => [request.engine, request.guidance])).toEqual([["sparrow", []]]);
  });

  it("only listens to the device that is doing the job", async () => {
    gateway.brain.mover = movesWith([longWait, finished]);
    const { here, near } = await account();
    const there = await attachOverHttp(gateway.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    await say(here, "Wait for the slow page");
    const started = (await near.until(goal("running"))) as TaskEvent;
    expect(await interrupt(there, started.task.id)).toBe(404);
    expect(await interrupt(here, "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99")).toBe(404);
  });
});

describe("for later: a goal's result is kept when she asked", () => {
  it("keeps the result in Screen, says so in the chat, and keeps nothing for an ordinary goal", async () => {
    gateway.brain.mover = movesWith([finished]);
    const { here, near } = await account();
    await say(here, "Write a shopping list in Notepad and keep it for later");

    const kept = (await near.until((event) => event.type === "later")) as Extract<GatewayEvent, { type: "later" }>;
    const completed = (await near.until(goal("completed"))) as TaskEvent;
    expect(kept.item).toMatchObject({ title: "Write a shopping list in Notepad", body: "Done. Your shopping list is in Notepad.", task_id: completed.task.id, seen_at: null });
    await near.until(venom("text", "I kept this for later."));

    gateway.brain.mover = movesWith([finished]);
    await say(here, "press 7 on the calculator");
    await near.until((event) => event.type === "task" && event.task.status === "completed" && event.task.request_text === "press 7 on the calculator");
    const listed = LaterList.parse(await (await call(gateway.base, "GET", "/v1/later", { token: here.device_token })).json());
    expect(listed.items.map((item) => item.id)).toEqual([kept.item.id]);
  });
});

describe("step by step: a short follow-up hears what was asked just before", () => {
  it("tells the brain the earlier request and how it ended", async () => {
    gateway.brain.mover = movesWith([finished]);
    const { here, near } = await account();
    await say(here, "press 7 on the calculator");
    await near.until(goal("completed"));
    gateway.brain.mover = movesWith([finished]);
    const before = gateway.brain.moves.length;
    await say(here, "now press plus, 3 and equals");
    await near.until((event) => event.type === "task" && event.task.status === "completed" && event.task.request_text === "now press plus, 3 and equals");
    const asked = gateway.brain.moves.slice(before);
    expect(asked[0]?.earlier).toEqual({ goal: "press 7 on the calculator", result: "Done. Your shopping list is in Notepad.", title: null });
  });

  it("tells the brain the jobs of the last day that did not finish, so a loose follow-up can pick one up", async () => {
    gateway.brain.mover = movesWith([{ seen: "No AI rankings anywhere.", title: "Trending AI model", next: { kind: "cannot", reason: "The rankings page would not load." } }]);
    const { here, near } = await account();
    await say(here, "find the trending AI models on OpenRouter");
    await near.until(goal("failed"));
    gateway.brain.mover = movesWith([finished]);
    const before = gateway.brain.moves.length;
    await say(here, "okay now you can finish the task of the ai models");
    await near.until((event) => event.type === "task" && event.task.status === "completed" && event.task.request_text.startsWith("okay now"));
    expect(gateway.brain.moves.slice(before)[0]?.unfinished).toEqual([
      { goal: "find the trending AI models on OpenRouter", result: "The rankings page would not load.", title: "Trending AI model" },
    ]);
  });
});

describe("moving while the brain is still writing", () => {
  const whole: NextMove = { ...typing, next: { ...typing.next, then: [{ intent: "Select the whole list", effects: [], name: "key", key: "ctrl+a" }], finish: "Your shopping list is in Notepad." } } as NextMove;

  it("makes the first move as soon as it is written, then follows the rest of the same thought", async () => {
    let write: () => void = () => undefined;
    const written = new Promise<void>((resolve) => {
      write = resolve;
    });
    gateway.brain.mover = async (_request, started) => {
      started?.(NextMoveShape.parse(typing));
      await written;
      return choose(whole);
    };
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list");
    await vi.waitFor(() => expect(near.moves).toHaveLength(1), { timeout: 5000 });
    write();
    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect(near.moves.map((command) => command.move.name)).toEqual(["type", "key"]);
    expect(gateway.brain.moves.length - before).toBe(1);
    expect(ended.task.result).toBe("Done. Your shopping list is in Notepad.");
  });

  it("keeps the move it made and simply looks again when the rest of the thought is lost", async () => {
    let thoughts = 0;
    gateway.brain.mover = async (_request, started) => {
      thoughts += 1;
      if (thoughts > 1) {
        return choose(finished);
      }
      started?.(NextMoveShape.parse(typing));
      throw new BrainError("unreachable");
    };
    const { here, near } = await account();
    await say(here, "write my shopping list");
    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect([near.moves.length, thoughts, ended.task.moves]).toEqual([1, 2, 1]);
    expect(near.events.some((event) => event.type === "task" && event.task.status === "awaiting_confirmation")).toBe(false);
  });
});

describe("sure moves: one thought, several moves, each checked on the screen", () => {
  const clickThenTypeMove: Extract<NextMove["next"], { kind: "move" }> = {
    kind: "move",
    intent: "Click the text editor",
    effects: [],
    move: { name: "click", mark: 1, point: null, double: false },
    then: [
      { intent: "Type the shopping list", effects: [], name: "type", text: "Milk, bread, eggs", mark: 1 },
      { intent: "Select the whole list", effects: [], name: "key", key: "ctrl+a" },
    ],
  };

  const clickThenType: NextMove = { seen: "Notepad is open and empty.", title: "Shopping list", next: clickThenTypeMove };

  const planned: NextMove = { seen: "Notepad is open and empty.", title: "Shopping list", next: { ...clickThenTypeMove, finish: "Your shopping list is in Notepad." } };

  it("makes the sure moves without asking the model again, and says Done once with the job's name", async () => {
    gateway.brain.mover = movesWith([clickThenType, { seen: "The list is typed.", next: { kind: "done", answer: "Done — Your shopping list is in Notepad." } }]);
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list");

    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect(near.moves.map((command) => command.move.name)).toEqual(["click", "type", "key"]);
    expect(gateway.brain.moves.length - before).toBe(2);
    expect(ended.task.result).toBe("Done. Your shopping list is in Notepad.");
    const done = (await near.until(venom("report", "Done."))) as MessageEvent;
    expect(done.message.text).toBe('Done. Your shopping list is in Notepad. (3 moves on "Shopping list".)');
  });

  it("asks the model again as soon as the screen no longer shows what a sure move needs", async () => {
    const changing: Screen = { look: (count) => (count <= 1 ? notepad.look(count) : Observation.parse({ ...notepad.look(count), marks: marks.filter((mark) => mark.id !== 1).map((mark, index) => ({ ...mark, id: index + 1 })), focused: null })) };
    gateway.brain.mover = movesWith([clickThenType, finished]);
    const { here, near } = await account(changing);
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["click"]);
    expect(gateway.brain.moves.length - before).toBe(2);
  });

  it("finishes the job after the planned moves without asking the model again", async () => {
    gateway.brain.mover = movesWith([planned]);
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list");

    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect(near.moves.map((command) => command.move.name)).toEqual(["click", "type", "key"]);
    expect(gateway.brain.moves.length - before).toBe(1);
    expect(ended.task.result).toBe("Done. Your shopping list is in Notepad.");
  });

  it("asks the model again instead of finishing when the screen no longer fits the plan", async () => {
    const changing: Screen = { look: (count) => (count <= 1 ? notepad.look(count) : Observation.parse({ ...notepad.look(count), marks: marks.filter((mark) => mark.id !== 1).map((mark, index) => ({ ...mark, id: index + 1 })), focused: null })) };
    gateway.brain.mover = movesWith([planned, finished]);
    const { here, near } = await account(changing);
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["click"]);
    expect(gateway.brain.moves.length - before).toBe(2);
  });

  it("brings an open window forward and types into it in the same thought", async () => {
    const behind: Screen = {
      look: (count) =>
        Observation.parse({
          ...notepad.look(count),
          window: count <= 1 ? "venom - Visual Studio Code" : "Untitled - Notepad",
          app: count <= 1 ? "Code" : "Notepad",
          open: [
            { number: 1, app: "Code", title: "venom - Visual Studio Code" },
            { number: 2, app: "Notepad", title: "Untitled - Notepad" },
          ],
        }),
    };
    const forward: NextMove = {
      seen: "VS Code is in front and Notepad is open behind it.",
      next: {
        kind: "move",
        intent: "Bring Notepad to the front",
        effects: [],
        move: { name: "open", app: "Notepad", open: null, profile: null, window: 2 },
        then: [{ intent: "Type the shopping list", effects: [], name: "type", text: "Milk, bread, eggs", mark: null }],
        finish: "Your shopping list is in Notepad.",
      },
    };
    gateway.brain.mover = movesWith([forward]);
    const { here, near } = await account(behind);
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list in the open Notepad");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["open", "type"]);
    expect(gateway.brain.moves.length - before).toBe(1);
  });
});

describe("resuming: a loose continue picks the unfinished job up where it stopped", () => {
  it("carries the old goal, title, checklist, moves, notes and her answers into the resumed job, leads with her newest words, and asks nothing again", async () => {
    gateway.brain.mover = movesWith([
      { seen: "The desktop is showing.", steps: ["Open ChatGPT", "Ask about trending models", "Read the answer"], on: 1, title: "Trending AI models", next: { kind: "move", intent: "Open ChatGPT in Chrome", effects: [], move: { name: "open", app: "Chrome", open: "chatgpt.com", profile: null, window: null } } },
      { seen: "Chrome shows its profile picker.", on: 1, next: { kind: "ask", question: "Which Chrome account should I use?", choices: ["Cedrick", "Muncox"] } },
      { seen: "ChatGPT lists: 1. Amazon Ergo, 2. Google Gemini 4.", on: 3, next: { kind: "cannot", reason: "The free answers ran out." } },
    ]);
    const { here, near } = await account();
    await say(here, "ask ChatGPT which AI models are trending, then tell me the full list");
    await near.until(venom("report", "Which Chrome account should I use"));
    await say(here, "Cedrick");
    await near.until(goal("failed"));

    gateway.brain.script = (request) => [{ type: "done", intent: "task", text: request.text, document: null, plan: null, resume: request.jobs.length > 0 ? 1 : null, model: null, usage: understood }];
    gateway.brain.mover = movesWith([finished]);
    const before = gateway.brain.moves.length;
    const continued = await say(here, "can you continue");
    const started = (await near.until(answered(continued))) as MessageEvent;
    expect(started.message.text).toMatch(/^Picking up "Trending AI models" where I left off, buddy, on /);
    expect(gateway.brain.requests.at(-1)?.jobs).toEqual([{ number: 1, title: "Trending AI models", goal: "ask ChatGPT which AI models are trending, then tell me the full list" }]);

    const resumed = (await near.until((event) => event.type === "task" && event.task.request_text === "can you continue" && event.task.title === "Trending AI models")) as TaskEvent;
    expect(resumed.task.checklist.map((step) => step.words)).toEqual(["Open ChatGPT", "Ask about trending models", "Read the answer"]);
    await near.until((event) => event.type === "task" && event.task.request_text === "can you continue" && event.task.status === "completed");
    const asked = gateway.brain.moves.slice(before)[0];
    expect(asked?.goal).toBe("can you continue");
    expect(asked?.resumed).toBe("ask ChatGPT which AI models are trending, then tell me the full list");
    expect(asked?.guidance).toEqual(["Cedrick"]);
    expect(asked?.moves.map((made) => [made.intent, made.seen])).toEqual([["Open ChatGPT in Chrome", "The desktop is showing."]]);
    expect(asked?.unfinished).toEqual([]);
  });

  it("starts a new job as before when the message is not a continue", async () => {
    gateway.brain.mover = movesWith([finished]);
    const { here, near } = await account();
    const said = await say(here, "write my shopping list");
    expect(((await near.until(answered(said))) as MessageEvent).message.text).toMatch(/^On it, buddy\./);
    expect(gateway.brain.requests.at(-1)?.jobs).toEqual([]);
  });
});

describe("Definition of done 5 and 6: sensitive moves ask, password boxes are refused", () => {
  it("asks in the chat before it spends money, and a typed yes sends the move as confirmed", async () => {
    gateway.brain.mover = movesWith([paying, finished]);
    const { here, near } = await account();
    await say(here, "Buy the book in my basket");

    const question = (await near.until(venom("question", "Quick check, buddy."))) as MessageEvent;
    expect(question.message.move_id).not.toBeNull();
    expect(question.message.text).toContain('It presses the button named "Place your order".');
    expect(question.message.text).toContain("Next I would click Place your order on ");
    expect(near.moves).toHaveLength(0);

    const yes = await say(here, "yes");
    expect(((await near.until(answered(yes))) as MessageEvent).message.text).toBe("Okay, doing it now.");
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.confirmed)).toEqual([true]);
  });

  it("goes ahead without asking when it reaches a website, signs in or sends what she asked for", async () => {
    const outside: NextMove = { seen: "Chrome is open.", next: { kind: "move", intent: "Go to Bing", effects: ["reaches_outside"], move: { name: "type", text: "bing.com", mark: 1, enter: true } } };
    const sending: NextMove = { seen: "A reply box.", next: { kind: "move", intent: "Send the reply", effects: ["posts"], move: { name: "type", text: "See you at six", mark: 1, enter: true } } };
    gateway.brain.mover = movesWith([outside, signingIn, sending, finished]);
    const { here, near } = await account();
    await say(here, "Sign in and tell Amina I will see her at six");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => [command.move.name, command.confirmed])).toEqual([["type", false], ["click", false], ["type", false]]);
    expect(near.events.some(venom("question", "Quick check, buddy."))).toBe(false);
  });

  it("asks before a move her own rule covers, hands the brain her rules, and lets her add and remove them", async () => {
    const sending: NextMove = { seen: "A reply box.", next: { kind: "move", intent: "Send the reply to my boss", effects: ["posts"], move: { name: "type", text: "Done for today", mark: 1, enter: true }, rule: 1 } };
    gateway.brain.mover = movesWith([sending, finished]);
    const { here, near } = await account();
    const added = await call(gateway.base, "POST", "/v1/rules", { token: here.device_token, body: { words: "Ask me before sending anything to my boss" } });
    expect(added.status).toBe(201);
    const rule = OwnRule.parse(await added.json());
    expect((await call(gateway.base, "POST", "/v1/rules", { token: here.device_token, body: { words: "   " } })).status).toBe(400);
    await say(here, "Tell my boss I am done for today");

    const question = (await near.until(venom("question", "Quick check, buddy."))) as MessageEvent;
    expect(question.message.text).toContain('Your own rule says: "Ask me before sending anything to my boss".');
    const asked = near.events.find((event): event is MoveEvent => event.type === "move" && event.move.status === "asking");
    expect(asked?.move.detail).toBe('Your own rule says: "Ask me before sending anything to my boss".');
    expect(near.moves).toHaveLength(0);
    expect(gateway.brain.moves.at(-1)?.rules).toEqual(["Ask me before sending anything to my boss"]);
    await say(here, "yes");
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.confirmed)).toEqual([true]);

    expect((await call(gateway.base, "DELETE", `/v1/rules/${rule.id}`, { token: here.device_token })).status).toBe(204);
    expect((await call(gateway.base, "DELETE", `/v1/rules/${rule.id}`, { token: here.device_token })).status).toBe(404);
    expect(OwnRuleList.parse(await (await call(gateway.base, "GET", "/v1/rules", { token: here.device_token })).json()).rules).toEqual([]);
  });

  it("lets the guardian catch a move her rule covers that the thinker missed, asks when it cannot check, and never checks without rules", async () => {
    const saving: NextMove = { seen: "Word shows the speech.", next: { kind: "move", intent: "Click Save to save the speech as a file", effects: [], move: { name: "click", mark: 1, point: null, double: false } } };
    const { here, near } = await account();
    gateway.brain.mover = movesWith([saving, finished]);
    await say(here, "Type a speech in Word");
    await near.until(goal("completed"));
    expect(gateway.brain.guarded).toHaveLength(0);

    await call(gateway.base, "POST", "/v1/rules", { token: here.device_token, body: { words: "ask me before create file" } });
    gateway.brain.guardian = guardAs(1);
    gateway.brain.mover = movesWith([saving, finished]);
    await say(here, "Type another speech in Word");
    const caught = (await near.until((event) => venom("question", "Quick check, buddy.")(event) && event.message.text.includes('Your own rule says: "ask me before create file".'))) as MessageEvent;
    expect(caught.message.move_id).not.toBeNull();
    expect(gateway.brain.guarded.at(-1)).toMatchObject({ goal: "Type another speech in Word", rules: ["ask me before create file"], window: "Untitled - Notepad" });
    expect(gateway.brain.guarded.at(-1)?.move).toContain("Click Save to save the speech as a file");
    await say(here, "yes");
    await near.until((event) => event.type === "task" && event.task.request_text === "Type another speech in Word" && event.task.status === "completed");

    gateway.brain.guardian = () => ({ type: "failed", reason: "timeout", detail: "The model took too long to answer." });
    gateway.brain.mover = movesWith([saving, finished]);
    await say(here, "Type a third speech in Word");
    await near.until((event) => venom("question", "Quick check, buddy.")(event) && event.message.text.includes("I could not check this move against your own rules just now, so I am asking first."));
    gateway.brain.guardian = guardAs(null);
  });

  it("asks about her rule once per job: after her yes, the same rule never asks again in that job", async () => {
    const naming: NextMove = { seen: "The save box is open.", next: { kind: "move", intent: "Type the name Speech Two", effects: [], move: { name: "type", text: "Speech Two", mark: 1, enter: false } } };
    const saving: NextMove = { seen: "The name is typed.", next: { kind: "move", intent: "Click Save to create the file", effects: [], move: { name: "click", mark: 1, point: null, double: false }, rule: 1 } };
    const { here, near } = await account();
    await call(gateway.base, "POST", "/v1/rules", { token: here.device_token, body: { words: "ask me before create file" } });
    gateway.brain.guardian = guardAs(1);
    gateway.brain.mover = movesWith([naming, saving, saving, finished]);
    await say(here, "Save the speech as Speech Two");
    await near.until((event) => venom("question", "Quick check, buddy.")(event) && event.message.text.includes("type the name Speech Two"));
    const checks = gateway.brain.guarded.length;
    await say(here, "yes");
    await near.until((event) => event.type === "task" && event.task.request_text === "Save the speech as Speech Two" && event.task.status === "completed");

    expect(near.events.filter((event) => venom("question", "Quick check, buddy.")(event))).toHaveLength(1);
    expect(near.moves.slice(-3).map((command) => command.confirmed)).toEqual([true, false, false]);
    expect(gateway.brain.guarded).toHaveLength(checks);
    gateway.brain.guardian = guardAs(null);
  });

  it("tells the guardian what VENOM already did in this job, so a button that only opens the form is told apart from the one that finishes", async () => {
    const naming: NextMove = { seen: "The form is open.", next: { kind: "move", intent: "Type the bucket name", effects: [], move: { name: "type", text: "venom-test", mark: 1, enter: false } } };
    const creating: NextMove = { seen: "The name is in.", next: { kind: "move", intent: "Click Create bucket to finish", effects: [], move: { name: "click", mark: 1, point: null, double: false } } };
    const { here, near } = await account();
    await call(gateway.base, "POST", "/v1/rules", { token: here.device_token, body: { words: "ask me before creating anything" } });
    gateway.brain.guardian = guardAs(null);
    gateway.brain.mover = movesWith([naming, creating, finished]);
    const before = gateway.brain.guarded.length;
    await say(here, "Create a bucket called venom-test");
    await near.until((event) => event.type === "task" && event.task.request_text === "Create a bucket called venom-test" && event.task.status === "completed");

    const checked = gateway.brain.guarded.slice(before);
    expect(checked.map((asked) => asked.done)).toEqual([[], ["Type the bucket name"]]);
  });

  it("a no cancels the goal and nothing is clicked", async () => {
    gateway.brain.mover = movesWith([paying, finished]);
    const { here, near } = await account();
    await say(here, "Buy the book in my basket");
    await near.until(venom("question", "Quick check, buddy."));

    const no = await say(here, "no");
    expect(((await near.until(answered(no))) as MessageEvent).message.text).toBe('Okay, I did not do it, and I stopped working on "Buy the book in my basket".');
    await near.until(goal("cancelled"));
    await near.until(moved("declined"));
    expect(near.moves).toHaveLength(0);
  });

  it("never types into a password box, says so and waits for her word", async () => {
    gateway.brain.mover = movesWith([password, finished]);
    const { here, near } = await account();
    await say(here, "Sign in to my bank");

    const refused = (await near.until(venom("report", "VENOM never types into a password box."))) as MessageEvent;
    expect(refused.message.text).toContain("Say no if you want me to stop here.");
    await near.until(goal("awaiting_confirmation"));
    const no = await say(here, "no");
    expect(((await near.until(answered(no))) as MessageEvent).message.text).toBe('Okay, I stopped working on "Sign in to my bank" there.');
    await near.until(goal("cancelled"));
    expect(near.moves).toHaveLength(0);
  });

  it("works in a terminal, a code editor and an AI chat she asked about without asking her permission", async () => {
    for (const [window, app] of [["Command Prompt", "cmd"], ["venom - Visual Studio Code", "code"], ["Claude", "chrome"]] as const) {
      gateway.brain.mover = movesWith([typing, finished]);
      const inApp: Screen = { look: () => Observation.parse({ ...notepad.look(1), window, app }) };
      const { here, near } = await account(inApp);
      await say(here, "check the port that mysql runs on");
      await near.until(goal("completed"));
      expect(near.moves.map((command) => command.move.name)).toEqual(["type"]);
      expect(near.events.some(moved("refused"))).toBe(false);
    }
  });

  it("keeps its hands off VENOM's own window without asking her, tells the brain why, and carries on in the right app", async () => {
    const inVenom: Screen = { look: () => Observation.parse({ ...notepad.look(1), window: "VENOM", app: "electron" }) };
    const intoVenom: NextMove = { seen: "VENOM is in front.", next: { kind: "move", intent: "Type into VENOM's chat box", effects: [], move: { name: "type", text: "run the tests", mark: 1, enter: true } } };
    gateway.brain.mover = movesWith([intoVenom, opening, finished]);
    const { here, near } = await account(inVenom);
    const before = gateway.brain.moves.length;
    await say(here, "write my shopping list in Notepad");

    const kept = (await near.until(moved("refused"))) as MoveEvent;
    expect(kept.move).toMatchObject({ number: 1, detail: ownWindowWords });
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["open"]);
    expect(gateway.brain.moves.slice(before)[1]?.moves[0]).toMatchObject({ outcome: "refused", detail: ownWindowWords });
  });

  it("stops kindly when the brain keeps reaching into VENOM's own window", async () => {
    const inVenom: Screen = { look: () => Observation.parse({ ...notepad.look(1), window: "VENOM", app: "electron" }) };
    gateway.brain.mover = movesWith([typing, typing, typing, finished]);
    const { here, near } = await account(inVenom);
    await say(here, "write my shopping list");

    const ended = (await near.until(goal("failed"))) as TaskEvent;
    expect(ended.task.result).toBe(`That did not work. ${ownWindowWords} I stopped working on "write my shopping list" after 0 moves.`);
    expect(near.moves).toHaveLength(0);
  });

  it("fills a secret through the sealed card on her computer without asking first, and goes on with the job", async () => {
    const sealing: NextMove = { seen: "GitHub asks for the code from her phone.", next: { kind: "move", intent: "Fill in the code from her phone", effects: ["uses_credential"], move: { name: "secret", mark: 3, kind: "code", digits: 6, asking: "GitHub wants the 6-digit code from your phone" } } };
    gateway.brain.mover = movesWith([sealing, finished]);
    const { here, near } = await account(notepad);
    await say(here, "make my repo private");

    await near.until(goal("completed"));
    expect(near.moves.map((command) => [command.move, command.confirmed])).toEqual([[{ name: "secret", mark: 3, kind: "code", digits: 6, asking: "GitHub wants the 6-digit code from your phone" }, false]]);
    expect(near.events.some((event) => event.type === "message" && event.message.text.includes("?"))).toBe(false);
  });

  it("stops kindly when she keeps the secret to herself", async () => {
    const sealing: NextMove = { seen: "GitHub asks for the code from her phone.", next: { kind: "move", intent: "Fill in the code from her phone", effects: [], move: { name: "secret", mark: 3, kind: "code", digits: 6, asking: "GitHub wants the 6-digit code from your phone" } } };
    gateway.brain.mover = movesWith([sealing, finished]);
    const keeping: Screen = { look: notepad.look, move: () => ({ outcome: "refused", detail: unsealedWords }) };
    const { here, near } = await account(keeping);
    await say(here, "make my repo private");

    const ended = (await near.until(goal("cancelled"))) as TaskEvent;
    expect(ended.task.result).toBe('Okay, I left that box empty and stopped working on "make my repo private". Ask me again whenever you want to finish it.');
    expect(ended.task.brief).toBe(endBriefs.unsealed);
  });

  it("reads a spot before clicking it, and clicks without asking when nothing there spends money", async () => {
    gateway.brain.mover = movesWith([{ seen: "A page.", next: { kind: "move", intent: "Click the corner", effects: [], move: { name: "click", mark: null, point: { x: 5, y: 790 }, double: false } } }, finished]);
    const { here, near } = await account();
    await say(here, "Click the corner");
    await near.until(goal("completed"));
    expect(near.spots.map((command) => command.point)).toEqual([{ x: 5, y: 790 }]);
    expect(near.moves.map((command) => command.confirmed)).toEqual([false]);
  });

  it("reads its notes instead of scrolling back and forth over the same part", async () => {
    const scroll = (direction: "up" | "down"): NextMove => ({ seen: `Part of the answer, read while scrolling ${direction}.`, next: { kind: "move", intent: `Scroll ${direction}`, effects: [], move: { name: "scroll", direction, steps: 3, mark: null } } });
    gateway.brain.mover = movesWith([scroll("down"), scroll("up"), scroll("down"), scroll("up"), finished]);
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "read me the whole answer");

    const held = (await near.until(moved("refused"))) as MoveEvent;
    expect(held.move).toMatchObject({ number: 4, detail: "I already read this part and kept notes on it, so I did not scroll back again." });
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name === "scroll" && command.move.direction)).toEqual(["down", "up", "down"]);
    expect(gateway.brain.moves.slice(before)[4]?.moves.map((made) => made.seen)).toEqual([
      "Part of the answer, read while scrolling down.",
      "Part of the answer, read while scrolling up.",
      "Part of the answer, read while scrolling down.",
      "Part of the answer, read while scrolling up.",
    ]);
  });

  it("does not keep clicking the same two places back and forth", async () => {
    const menu: ScreenMark[] = [
      { id: 1, kind: "button", name: "Profile menu", editable: false, password: false, box: { x: 1200, y: 10, width: 30, height: 30 } },
      { id: 2, kind: "button", name: "Slasher", editable: false, password: false, box: { x: 1000, y: 200, width: 200, height: 30 } },
    ];
    const chrome: Screen = {
      look: () => Observation.parse({ picture: screenPicture, width: 1280, height: 800, window: "New Tab - Google Chrome", app: "Chrome", marks: menu, focused: null }),
      move: ({ move }) => ({ outcome: "done", detail: move.name === "click" && move.mark !== null ? `Clicked mark ${move.mark} '${menu[move.mark - 1]?.name ?? ""}' in 'New Tab'.` : "Done." }),
    };
    const click = (mark: 1 | 2): NextMove => ({ seen: "Chrome shows its profile menu.", next: { kind: "move", intent: `Click ${mark === 1 ? "the profile menu" : "the Slasher profile"}`, effects: [], move: { name: "click", mark, point: null, double: false } } });
    gateway.brain.mover = movesWith([click(1), click(2), click(1), click(2), click(1), finished]);
    const { here, near } = await account(chrome);
    await say(here, "use slasher to download mysql");

    const held = (await near.until(moved("refused"))) as MoveEvent;
    expect(held.move).toMatchObject({ number: 5, detail: "I clicked these same two places back and forth and it did not get me further, so I did not click again. I will try another way." });
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name === "click" && command.move.mark)).toEqual([1, 2, 1, 2]);
  });

  it("never makes the same move again after it changed nothing, and tells the brain why", async () => {
    const changes = [null, ['The window in front now reads "Node.js — Run JavaScript Everywhere".'], [nothingChanged]];
    let pressed = 0;
    const chrome: Screen = {
      look: () => Observation.parse({ picture: screenPicture, width: 1280, height: 800, window: "Node.js — Run JavaScript Everywhere - Google Chrome", app: "Chrome", marks: [], focused: null, changed: changes[Math.min(pressed, changes.length - 1)] }),
      move: () => {
        pressed += 1;
        return { outcome: "done", detail: "Pressed alt+left in 'Node.js — Run JavaScript Everywhere - Google Chrome'." };
      },
    };
    const back: NextMove = { seen: "The Node.js home page.", next: { kind: "move", intent: "Go back to the page before", effects: [], move: { name: "key", key: "alt+left" } } };
    gateway.brain.mover = movesWith([back, back, back, finished]);
    const { here, near } = await account(chrome);
    const before = gateway.brain.moves.length;
    await say(here, "go back to the git download page");

    const held = (await near.until(moved("refused"))) as MoveEvent;
    expect(held.move).toMatchObject({ number: 3, detail: "That same move changed nothing on the screen last time, so I did not make it again. I will try another way." });
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["key", "key"]);
    expect(gateway.brain.moves.at(-1)?.moves.map((past) => past.outcome)).toEqual(["done", "done", "refused"]);
    expect(gateway.brain.moves.length - before).toBe(4);
  });

  it("never clicks a download again once that click started it, and still lets the model wait when it wants to", async () => {
    const page: ScreenMark[] = [
      { id: 1, kind: "link", name: "Node.js", editable: false, password: false, box: { x: 20, y: 10, width: 120, height: 30 } },
      { id: 2, kind: "link", name: "Windows Installer (.msi)", editable: false, password: false, box: { x: 400, y: 300, width: 220, height: 40 } },
    ];
    const folder = [null, null, { started: 1, going: 1, finished: [] }, { started: 0, going: 0, finished: ["node-v26.14.0-x64.msi"] }];
    const chrome: Screen = {
      look: (count) =>
        Observation.parse({ picture: screenPicture, width: 1280, height: 800, window: "Download Node.js - Google Chrome", app: "Chrome", marks: page, focused: null, downloads: folder[Math.min(count, folder.length - 1)] }),
      move: ({ move }) => ({ outcome: "done", detail: move.name === "click" && move.mark !== null ? `Clicked mark ${move.mark} '${page[move.mark - 1]?.name ?? ""}'.` : "Done." }),
    };
    const fetch: NextMove = { seen: "The Node.js download page.", next: { kind: "move", intent: "Click the Windows Installer (.msi) download button", effects: [], move: { name: "click", mark: 2, point: null, double: false } } };
    const wait: NextMove = { seen: "The download bubble.", next: { kind: "move", intent: "Wait for the download to finish", effects: [], move: { name: "pause", seconds: 1, download: true } } };
    gateway.brain.mover = movesWith([fetch, fetch, wait, finished]);
    const { here, near } = await account(chrome);
    const before = gateway.brain.moves.length;
    await say(here, "download node.js");

    const again = (await near.until(moved("refused"))) as MoveEvent;
    expect(again.move).toMatchObject({ number: 2, detail: "That click already started a download, so I did not click it again: another click only saves another copy. Wait for it with one download pause." });
    await near.until(goal("completed"));
    expect(near.moves.map((command) => command.move.name)).toEqual(["click", "pause"]);
    expect(gateway.brain.moves.slice(before)[3]?.observation.downloads).toEqual({ started: 0, going: 0, finished: ["node-v26.14.0-x64.msi"] });
  });

  it("writes the download into the click's own result, and finishes kindly when the model tries the same download again", async () => {
    const page: ScreenMark[] = [{ id: 1, kind: "link", name: "Windows Installer (.msi)", editable: false, password: false, box: { x: 400, y: 300, width: 220, height: 40 } }];
    const folder = [null, null, { started: 1, going: 0, finished: ["node-v26.14.0-x64 (1).msi"] }];
    const chrome: Screen = {
      look: (count) => Observation.parse({ picture: screenPicture, width: 1280, height: 800, window: "Download Node.js - Google Chrome", app: "Chrome", marks: page, focused: null, downloads: folder[Math.min(count, folder.length - 1)] }),
      move: () => ({ outcome: "done", detail: "Clicked mark 1 'Windows Installer (.msi)'." }),
    };
    const fetch: NextMove = { seen: "The Node.js download page.", next: { kind: "move", intent: "Click the Windows Installer (.msi) download button", effects: [], move: { name: "click", mark: 1, point: null, double: false } } };
    gateway.brain.mover = movesWith([fetch, fetch, finished]);
    const { here, near } = await account(chrome);
    const before = gateway.brain.moves.length;
    await say(here, "download node.js again");

    const ended = (await near.until(goal("completed"))) as TaskEvent;
    expect(ended.task.result).toBe('Done. I downloaded "node-v26.14.0-x64 (1).msi". It is in your Downloads folder.');
    expect(near.moves.map((command) => command.move.name)).toEqual(["click"]);
    expect(gateway.brain.moves.slice(before)[1]?.moves.at(-1)?.detail).toBe('Clicked mark 1 \'Windows Installer (.msi)\'. This click downloaded "node-v26.14.0-x64 (1).msi", finished in the Downloads folder.');
  });
});

describe("Definition of done 4: guidance while it works reaches every move after it", () => {
  it("keeps what she types for the rest of the job", async () => {
    let release = () => {};
    gateway.brain.mover = once([waiting, waiting, finished], new Promise<void>((resolve) => (release = resolve)));
    const { here, near } = await account();
    const before = gateway.brain.moves.length;
    await say(here, "Find the search box");
    await near.until((event) => event.type === "task" && event.task.kind === "goal");
    while (gateway.brain.moves.length === before || near.looks.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const asked = gateway.brain.moves.length;
    const guided = await say(here, "use the search box instead");
    expect(((await near.until(answered(guided))) as MessageEvent).message.text).toBe("Got it. I will use that in my next move.");
    release();
    await near.until(goal("completed"));
    expect(gateway.brain.moves[asked - 1]?.guidance).toEqual([]);
    expect(gateway.brain.moves.length).toBeGreaterThanOrEqual(asked + 2);
    expect(gateway.brain.moves.slice(asked).map((request) => request.guidance)).toEqual(gateway.brain.moves.slice(asked).map(() => ["use the search box instead"]));
  });

  it("passes on her answer when VENOM asks her something", async () => {
    gateway.brain.mover = movesWith([{ seen: "Two accounts are signed in.", next: { kind: "ask", question: "Which account should I use, the first or the second?" } }, finished]);
    const { here, near } = await account();
    await say(here, "Open my LinkedIn");
    await near.until(venom("report", "Which account should I use"));
    const reply = await say(here, "the second one");
    expect(((await near.until(answered(reply))) as MessageEvent).message.text).toBe("Got it, carrying on with that.");
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.guidance).toEqual(['You asked: "Which account should I use, the first or the second?" The user answered: the second one']);
  });

  it("attaches her own advisors in her order, keeps them to her account, and hands the brain only the ones that are on", async () => {
    const { here, near } = await account();
    const stranger = await account();
    const add = async (body: Record<string, unknown>) => AdvisorSchema.parse(await (await call(gateway.base, "POST", "/v1/advisors", { token: here.device_token, body })).json());
    const claude = await add({ name: "My Claude", kind: "app", where: "Claude" });
    const google = await add({ name: "Google", kind: "site", where: "google.com", browser: "Chrome · Slasher" });
    const gpt = await add({ name: "ChatGPT", kind: "site", where: "chatgpt.com", browser: "Edge" });
    expect((await call(gateway.base, "POST", "/v1/advisors", { token: here.device_token, body: { name: "Bad", kind: "site", where: "x.com" } })).status).toBe(400);
    expect((await call(gateway.base, "PATCH", `/v1/advisors/${gpt.id}`, { token: here.device_token, body: { place: 1 } })).status).toBe(200);
    expect((await call(gateway.base, "PATCH", `/v1/advisors/${google.id}`, { token: here.device_token, body: { on: false } })).status).toBe(200);
    expect((await call(gateway.base, "PATCH", `/v1/advisors/${claude.id}`, { token: stranger.here.device_token, body: { on: false } })).status).toBe(404);
    expect((await call(gateway.base, "DELETE", `/v1/advisors/${claude.id}`, { token: stranger.here.device_token })).status).toBe(404);
    const listed = AdvisorList.parse(await (await call(gateway.base, "GET", "/v1/advisors", { token: here.device_token })).json());
    expect(listed.advisors.map((advisor) => [advisor.name, advisor.place, advisor.on])).toEqual([["ChatGPT", 1, true], ["My Claude", 2, true], ["Google", 3, false]]);
    expect(AdvisorList.parse(await (await call(gateway.base, "GET", "/v1/advisors", { token: stranger.here.device_token })).json()).advisors).toEqual([]);

    gateway.brain.mover = movesWith([{ seen: "Notepad is open.", next: { kind: "done", answer: "Notepad is open and ready." } }]);
    await say(here, "Open Notepad");
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.advisors).toEqual([
      { name: "ChatGPT", kind: "site", where: "chatgpt.com", browser: "Edge" },
      { name: "My Claude", kind: "app", where: "Claude", browser: null },
    ]);
    expect((await call(gateway.base, "DELETE", `/v1/advisors/${gpt.id}`, { token: here.device_token })).status).toBe(204);
  });

  it("counts an advisor as asked once per job when the brain names it, and as helped when the job is done", async () => {
    const { here, near } = await account();
    const added = await call(gateway.base, "POST", "/v1/advisors", { token: here.device_token, body: { name: "My Claude", kind: "site", where: "claude.ai", browser: "Chrome" } });
    expect(added.status).toBe(201);
    gateway.brain.mover = movesWith([
      { seen: "Claude is open.", advisor: "my claude", next: { kind: "move", intent: "Ask My Claude", effects: [], move: { name: "type", text: "How do I split the screen?", mark: 1, enter: true } } },
      { seen: "Claude is thinking.", advisor: "My Claude", next: { kind: "move", intent: "Wait for the answer", effects: [], move: { name: "pause", seconds: 2 } } },
      { seen: "Claude answered.", next: { kind: "done", answer: "My Claude says Win and an arrow key." } },
    ]);
    await say(here, "Ask My Claude how to split the screen");
    await near.until(goal("completed"));
    const [advisor] = AdvisorList.parse(await (await call(gateway.base, "GET", "/v1/advisors", { token: here.device_token })).json()).advisors;
    expect(advisor).toMatchObject({ asked: 1, helped: 1 });
    expect(near.events.filter(venom("report", "I'm asking")).map((event) => event.message.text)).toEqual([askingAdvisorWords("My Claude")]);
  });

  it("learns the way that worked and the ways that failed, and hands them to the brain in the next job", async () => {
    const { here, near } = await account();
    const scroll = { way: "Scroll the sheet in Excel", backups: ["Count with a script"], done_when: "I can name the top payee" };
    const script = { way: "Count with a script", backups: [], done_when: "I can name the top payee" };
    gateway.brain.mover = movesWith([
      { seen: "The desktop is showing.", approach: scroll, next: { kind: "move", intent: "Open Chrome", effects: [], move: { name: "open", app: "Chrome", open: null, profile: null, window: null } } },
      { seen: "Chrome is open.", approach: script, next: { kind: "move", intent: "Open Chrome", effects: [], move: { name: "open", app: "Chrome", open: null, profile: null, window: null } } },
      { seen: "Chrome is open.", next: { kind: "done", answer: "MTN has the most failures." } },
    ]);
    await say(here, "Which payee has the most failures?");
    await near.until(goal("completed"));

    gateway.brain.mover = movesWith([{ seen: "Notepad is open.", next: { kind: "done", answer: "Notepad is open and ready." } }]);
    await say(here, "Count the failures again");
    await near.until((event) => event.type === "task" && event.task.request_text === "Count the failures again" && event.task.status === "completed");
    expect(gateway.brain.moves.at(-1)?.lessons).toEqual([{ goal: "Which payee has the most failures?", worked: true, way: "Count with a script", failed: ["Scroll the sheet in Excel"] }]);
  });

  it("hands the brain the skills VENOM learned that fit the job, and none that do not", async () => {
    const { here, near } = await account();
    const pivot = { name: "Make a pivot table in Excel", purpose: "Sum sales by region in an Excel sheet.", steps: ["Select the data", "Insert, PivotTable"], tricks: ["Another source says: press Ctrl+T first"] };
    const cake = { name: "Bake a chocolate cake", purpose: "Bake a cake for a birthday.", steps: ["Mix flour and cocoa"], tricks: [] };
    await gateway.skills.keep(here.account.id, crypto.randomUUID(), pivot, { kind: "video", ref: "https://youtu.be/pivot1", title: "Pivot tables" }, null);
    await gateway.skills.keep(here.account.id, crypto.randomUUID(), cake, { kind: "text", ref: "her notes", title: "Cake" }, null);
    gateway.brain.mover = movesWith([finished]);
    await say(here, "Make a pivot table of the sales by region in Excel");
    await near.until(goal("completed"));
    expect(gateway.brain.moves.at(-1)?.skills).toEqual([pivot]);
  });

  it("hands the brain her saved places from the first look on every later look of the job", async () => {
    const saved = [{ browser: "Chrome", profile: "Your Chrome", account: "cedrickngabo03@gmail.com", kind: "shortcut", title: "ASW", url: "https://console.aws.amazon.com/" }] as const;
    const glancing: Screen = { look: (count) => Observation.parse({ picture: screenPicture, width: 1280, height: 800, window: "New Tab - Google Chrome", app: "chrome", marks, focused: 1, places: count === 1 ? saved : null }) };
    gateway.brain.mover = movesWith([typing, typing, finished]);
    const { here, near } = await account(glancing);
    await say(here, "Open my AWS console");
    await near.until(goal("completed"));
    expect(gateway.brain.moves.slice(-3).map((asked) => asked.places)).toEqual([saved, saved, saved]);
  });

  it("hands the brain its own approach on every later look until it thinks of a new one", async () => {
    const thought = { way: "Count the failures with a script", backups: ["Read the file whole"], done_when: "I can name the payee with the most failures" };
    const rethought = { way: "Read the file whole", backups: [], done_when: "I can name the payee with the most failures" };
    gateway.brain.mover = movesWith([
      { seen: "The desktop is showing.", approach: thought, next: { kind: "move", intent: "Open Chrome", effects: [], move: { name: "open", app: "Chrome", open: null, profile: null, window: null } } },
      { seen: "Chrome is open.", next: { kind: "move", intent: "Open Chrome", effects: [], move: { name: "open", app: "Chrome", open: null, profile: null, window: null } } },
      { seen: "Chrome is open.", approach: rethought, next: { kind: "move", intent: "Open Chrome", effects: [], move: { name: "open", app: "Chrome", open: null, profile: null, window: null } } },
      { seen: "Chrome is open.", next: { kind: "done", answer: "MTN has the most failures." } },
    ]);
    const { here, near } = await account();
    await say(here, "Which payee has the most failures?");
    await near.until(goal("completed"));
    expect(gateway.brain.moves.slice(-4).map((asked) => asked.approach)).toEqual([null, thought, thought, rethought]);
  });

  it("keeps a live checklist, the job's own title and the open question on the job, and a bare continue still reaches the brain", async () => {
    gateway.brain.mover = movesWith([
      { seen: "The desktop is showing.", steps: ["Open Chrome", "Pick your account", "Open Gmail"], on: 1, title: "Gmail inbox", next: { kind: "move", intent: "Open Chrome", effects: [], move: { name: "open", app: "Chrome", open: null, profile: null, window: null } } },
      { seen: "Chrome shows its profile picker.", on: 2, next: { kind: "ask", question: "Which one is you, buddy?", choices: ["Novemba", "Cedrick"] } },
      { seen: "Chrome shows its profile picker.", on: 2, next: { kind: "ask", question: "Which name should I click?", choices: ["Novemba", "Cedrick"] } },
      { seen: "Gmail is open.", on: 3, next: { kind: "done", answer: "Your Gmail is open." } },
    ]);
    const { here, near } = await account();
    await say(here, "Open my Gmail");
    const asked = (await near.until((event) => event.type === "task" && event.task.asking?.question === "Which one is you, buddy?")) as TaskEvent;
    expect(asked.task.asking?.choices).toEqual(["Novemba", "Cedrick"]);
    expect(asked.task.title).toBe("Gmail inbox");
    expect(asked.task.checklist).toEqual([
      { words: "Open Chrome", state: "done" },
      { words: "Pick your account", state: "now" },
      { words: "Open Gmail", state: "next" },
    ]);
    const first = await say(here, "continue");
    expect(((await near.until(answered(first))) as MessageEvent).message.text).toBe("Okay, carrying on.");
    await near.until((event) => event.type === "task" && event.task.asking?.question === "Which name should I click?");
    expect(gateway.brain.moves.at(-1)?.guidance).toEqual(['You asked: "Which one is you, buddy?" The user answered: continue']);
    await say(here, "the purple one, Novemba");
    const completed = (await near.until(goal("completed"))) as TaskEvent;
    expect(completed.task.asking).toBeNull();
    expect(completed.task.checklist.every((step) => step.state === "done")).toBe(true);
    expect(gateway.brain.moves.at(-1)?.guidance).toEqual(['You asked: "Which one is you, buddy?" The user answered: continue', 'You asked: "Which name should I click?" The user answered: the purple one, Novemba']);
    expect(gateway.brain.moves.at(-1)?.checklist.map((step) => step.state)).toEqual(["done", "now", "next"]);
  });
});

describe("Definition of done 7 and 8: stop wins, and long goals ask to keep going", () => {
  it("stops between moves at once and records the move as stopped", async () => {
    gateway.brain.mover = movesWith([longWait, finished]);
    const { here, near } = await account();
    await say(here, "Wait for the slow page");
    while (near.moves.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await say(here, "stop");
    await near.until(goal("stopped"));
    await near.until(moved("stopped"));
    const looks = near.looks.length;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(near.looks).toHaveLength(looks);
    expect(near.stops).toHaveLength(1);
  });

  it("does not ask while the job really moves on, and asks when it stays on the same step", async () => {
    const limited = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { moves: 2, retryMs: 10 } });
    const steps = ["Read the first file", "Read the second file", "Say what I found"];
    limited.brain.script = handToLoop;
    limited.brain.mover = movesWith([{ ...waiting, steps, on: 1 }, { ...waiting, on: 2 }, { ...waiting, on: 2 }, { ...waiting, on: 3 }, { ...waiting, on: 3 }, { ...waiting, on: 3 }, finished]);
    accounts += 1;
    const here = await signUpOverHttp(limited.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    await call(limited.base, "PUT", "/v1/devices/current/capabilities", {
      token: here.device_token,
      body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } },
    });
    const near = await actingDevice(limited.base, here, { screen: notepad, speed: 20 });
    try {
      await call(limited.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Read both files" } });
      const paused = (await near.until(venom("report", "Shall I keep going?"))) as MessageEvent;
      expect(paused.message.text).toContain("I made 6 moves");
      await call(limited.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "yes" } });
      expect(((await near.until(goal("completed"))) as TaskEvent).task.moves).toBe(6);
    } finally {
      near.close();
      await limited.stop();
    }
  }, drillMs);

  it("pauses after the move limit and carries on after a yes", async () => {
    const limited = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { moves: 2, retryMs: 10 } });
    limited.brain.script = handToLoop;
    limited.brain.mover = movesWith([waiting, waiting, waiting, finished]);
    accounts += 1;
    const here = await signUpOverHttp(limited.base, environment.mailer, `goals-${accounts}@venom.test`, "goals secret word");
    await call(limited.base, "PUT", "/v1/devices/current/capabilities", {
      token: here.device_token,
      body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } },
    });
    const near = await actingDevice(limited.base, here, { screen: notepad, speed: 20 });
    try {
      await call(limited.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Keep waiting" } });
      const paused = (await near.until(venom("report", "Shall I keep going? I made 2 moves"))) as MessageEvent;
      expect(paused.message.text).toContain("Say yes for 2 more, or no to stop here.");
      await call(limited.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "yes" } });
      const done = (await near.until(goal("completed"))) as TaskEvent;
      expect(done.task.moves).toBe(3);
    } finally {
      near.close();
      await limited.stop();
    }
  }, drillMs);
});

describe("the computer's answers come back on their own routes", () => {
  it("refuses a look or a spot nobody is waiting for", async () => {
    const { here } = await account();
    const look = await call(gateway.base, "POST", "/v1/commands/observation", {
      token: here.device_token,
      body: { command_id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99", observation: notepad.look(1) },
    });
    expect(look.status).toBe(404);
    const spot = await call(gateway.base, "POST", "/v1/commands/spot", { token: here.device_token, body: { command_id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e99", spot: null } });
    expect(spot.status).toBe(404);
  });

  it("lists the moves of a goal only for its own account", async () => {
    const { here } = await account();
    const { here: stranger } = await account();
    const task = await gateway.goals.begin({ id: here.device.id, account_id: here.device.account_id }, here.device.id, "Open Notepad", "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e98");
    const own = await call(gateway.base, "GET", `/v1/tasks/${task.id}/moves`, { token: here.device_token });
    expect(TaskMoves.parse(await own.json())).toEqual({ moves: [] });
    const other = await call(gateway.base, "GET", `/v1/tasks/${task.id}/moves`, { token: stranger.device_token });
    expect(other.status).toBe(404);
    await gateway.goals.end(here.device.account_id, task.id, "cancelled", "Cleaned up after the test.", "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e97");
  });

  it("makes a small picture of the screen for the live view", () => {
    const small = thumbnailOf(screenPicture);
    expect(small).not.toBeNull();
    expect((small ?? "").length).toBeLessThan(screenPicture.length / 4);
    expect(thumbnailOf("bm90IGEgcGljdHVyZQ==")).toBeNull();
  });

  it("answers a move question through its own route", async () => {
    gateway.brain.mover = movesWith([paying, finished]);
    const { here, near } = await account();
    await say(here, "Buy the book in my basket");
    const question = (await near.until(venom("question", "Quick check, buddy."))) as MessageEvent;
    const response = await call(gateway.base, "POST", `/v1/tasks/${question.message.task_id ?? ""}/moves/${question.message.move_id ?? ""}/confirmation`, {
      token: here.device_token,
      body: { decision: "approve" },
    });
    expect(response.status).toBe(200);
    expect(TaskMove.parse(await response.json()).status).toBe("running");
    await near.until(goal("completed"));
  });
});
