import { nothingChanged, Observation, Task, type DeviceSession, type StartJob } from "@venom/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { choose, handToLoop, type ScriptedMove } from "../src/testing.ts";
import { actingDevice, type ActingDevice, type Screen as ActingScreen } from "./acting-device.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

const look = () => Observation.parse({ picture: "aGk=", width: 1280, height: 800, window: "BandLab", app: "Chrome", marks: [], focused: null });
const press: ScriptedMove = { seen: "BandLab is open.", next: { kind: "move", intent: "Press Tab", effects: [], move: { name: "key", key: "tab" } } };
const done: ScriptedMove = { seen: "The file is there.", next: { kind: "done", answer: "The beat is in Downloads." } };
const cannot: ScriptedMove = { seen: "Nothing.", next: { kind: "cannot", reason: "BandLab is down." } };
const ask: ScriptedMove = { seen: "Google lists Novemba.", next: { kind: "ask", question: "Please choose the Novemba account, then tell me." } };
const job: StartJob = {
  goal: "Make a 1 minute lo-fi beat in BandLab",
  title: "Lo-fi beat",
  brief: {
    plan: ["Set the tempo to 75", "Add soft drums"],
    deliverable: "lofi-beat-1.wav in Downloads",
    notes: ["Keep it slow."],
    sources: [{ name: "Chords", where: "https://example.com/chords", about: "Warm chords.", points: ["Use seventh chords"] }],
  },
  resumes: null,
  part: false,
};

let environment: Environment;
let gateway: RunningGateway;
let near: ActingDevice | null = null;
let here: DeviceSession;
let accounts = 0;

const start = (body: unknown) => call(gateway.base, "POST", "/v1/jobs/start", { token: here.device_token, body });
const ended = (id: string, status: Task["status"]) => near?.until((event) => event.type === "task" && event.task.id === id && event.task.status === status);
const thoughts = () => gateway.brain.moves.filter((request) => request.account_id === here.device.account_id);

async function arrive(connected = true, seen = look, move?: ActingScreen["move"]): Promise<void> {
  accounts += 1;
  here = await signUpOverHttp(gateway.base, environment.mailer, `jobs-${accounts}@venom.test`, "jobs secret word");
  await call(gateway.base, "PUT", "/v1/devices/current/capabilities", { token: here.device_token, body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } } });
  near = connected ? await actingDevice(gateway.base, here, { screen: { look: seen, ...(move === undefined ? {} : { move }) } }) : null;
  gateway.brain.script = handToLoop;
}

beforeAll(async () => {
  environment = await createEnvironment();
  gateway = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { retryMs: 10, moves: 2, totalMs: 60_000, jobMoves: 5, spotClicks: 3 } });
});

afterEach(() => near?.close());

afterAll(async () => {
  await gateway.stop();
  await destroyEnvironment(environment);
});

describe("starting a saved job", () => {
  it("works on it with everything it understood, without writing the job into the chat", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(thoughts().length === 1 ? press : done);
    const response = await start(job);
    expect(response.status).toBe(201);
    const task = Task.parse(await response.json());
    expect(task).toMatchObject({ title: "Lo-fi beat", request_text: job.goal, status: "running" });
    await ended(task.id, "completed");
    expect(thoughts().map((request) => request.brief)).toEqual([job.brief, job.brief]);
    const said = near?.events.flatMap((event) => (event.type === "message" ? [event.message.speaker] : [])) ?? [];
    expect(said).not.toContain("user");
  });

  it("does the click itself when it wanted to ask her for something she already said", async () => {
    await arrive();
    gateway.brain.mover = async (request) => choose(request.moves.length > 0 ? done : request.wondered === null ? ask : press);
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "completed");
    expect(thoughts().map((request) => request.wondered)).toEqual([null, "Please choose the Novemba account, then tell me.", null]);
    const asked = near?.events.filter((event) => event.type === "task" && event.task.asking !== null) ?? [];
    expect(asked).toEqual([]);
  });

  it("never asks once a job has started, and says why it could not go on", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(ask);
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "failed");
    expect(thoughts()).toHaveLength(3);
    const seen = near?.events.flatMap((event) => (event.type === "task" && event.task.id === task.id ? [event.task] : [])) ?? [];
    expect(seen.every(({ asking }) => asking === null)).toBe(true);
    expect(seen.at(-1)?.result).toContain("Please choose the Novemba account");
  });

  it("checks once that it is in the right account before it asks for a password", async () => {
    await arrive();
    const lock: ScriptedMove = { seen: "Google wants a password.", next: { kind: "move", intent: "Fill in the password", effects: ["uses_credential"], move: { name: "secret", mark: 1, kind: "password", digits: null, asking: "Google wants the password of Novemba." } } };
    gateway.brain.mover = async (request) => choose(request.moves.length > 0 ? done : request.unlocking === null ? lock : press);
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "completed");
    expect(thoughts().map((request) => request.unlocking)).toEqual([null, "Google wants the password of Novemba.", null]);
    expect(near?.moves).toHaveLength(1);
  });

  it("keeps the screen work of a workshop job out of the chat, and only that", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(done);
    const chat = async () => ((await (await call(gateway.base, "GET", "/v1/messages", { token: here.device_token })).json()) as { messages: { task_id: string | null }[] }).messages.map((message) => message.task_id);
    const part = Task.parse(await (await start({ ...job, part: true })).json());
    await ended(part.id, "completed");
    expect(part.job).toBe(true);
    expect(await chat()).not.toContain(part.id);
    const small = Task.parse(await (await start(job)).json());
    await ended(small.id, "completed");
    expect(small.job).toBe(false);
    await vi.waitFor(async () => expect(await chat()).toContain(small.id));
  });

  it("tells the thinker to leave a step whose moves change nothing", async () => {
    await arrive(true, () => Observation.parse({ ...look(), changed: [nothingChanged] }));
    const keys = ["left", "right", "home", "end"] as const;
    gateway.brain.mover = async (request) => choose(request.lingering !== null ? done : { seen: "The tempo shows 141.", steps: ["Set the tempo", "Save"], on: 1, next: { kind: "move", intent: "Change the tempo", effects: [], move: { name: "key", key: keys[thoughts().length - 1] ?? "tab" } } });
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "completed");
    expect(thoughts().at(-1)?.lingering).toBe("Set the tempo");
    expect(near?.moves).toHaveLength(4);
  });

  it("tells the workshop exactly why its moves failed", async () => {
    const why = "Something else is covering mark 34.";
    await arrive(true, look, () => ({ outcome: "failed", detail: why }));
    gateway.brain.mover = async () => choose({ seen: "The project page.", next: { kind: "move", intent: "Click Studio", effects: [], move: { name: "key", key: "enter" } } });
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "failed");
    const last = near?.events.findLast((event) => event.type === "task" && event.task.id === task.id);
    expect(last?.type === "task" ? last.task.result : null).toBe(`3 moves in a row did not work. The last one was "Click Studio": ${why}`);
  });

  it("stops clicking one by one inside a picture and tells the workshop to bring in a file", async () => {
    await arrive();
    gateway.brain.mover = async () =>
      choose({ seen: "The drum grid.", next: { kind: "move", intent: "Switch on the next step", effects: [], move: { name: "click", mark: null, point: { x: 40 + thoughts().length * 50, y: 60 }, double: false } } });
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "failed");
    const last = near?.events.findLast((event) => event.type === "task" && event.task.id === task.id);
    expect(last?.type === "task" ? last.task.result : null).toContain("Make this content as a file with a script");
    expect(near?.moves).toHaveLength(3);
  });

  it("ends a job that takes too many moves without asking to keep going", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(press);
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "failed");
    const seen = near?.events.flatMap((event) => (event.type === "task" && event.task.id === task.id ? [event.task] : [])) ?? [];
    expect(seen.every(({ asking }) => asking === null)).toBe(true);
    expect(seen.at(-1)?.result).toContain("not finished after");
  });

  it("may make more moves than a chat job before it asks to keep going", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(thoughts().length <= 4 ? press : done);
    const task = Task.parse(await (await start(job)).json());
    await ended(task.id, "completed");
    expect(near?.moves).toHaveLength(4);
  });

  it("picks up a job that did not finish, and starts a finished one from the beginning", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(thoughts().length === 1 ? press : cannot);
    const first = Task.parse(await (await start(job)).json());
    await ended(first.id, "failed");
    gateway.brain.mover = async () => choose(done);
    const second = Task.parse(await (await start({ ...job, resumes: first.id })).json());
    await ended(second.id, "completed");
    expect(thoughts().at(-1)).toMatchObject({ resumed: job.goal, brief: job.brief, moves: [{ intent: "Press Tab" }] });
    const third = Task.parse(await (await start({ ...job, resumes: second.id })).json());
    await ended(third.id, "completed");
    expect(thoughts().at(-1)).toMatchObject({ resumed: null, moves: [] });
  });

  it("keeps what it understood when the user says carry on in the chat", async () => {
    await arrive();
    gateway.brain.mover = async () => choose(cannot);
    const first = Task.parse(await (await start(job)).json());
    await ended(first.id, "failed");
    gateway.brain.script = (request) => handToLoop(request).map((step) => ("type" in step && step.type === "done" ? { ...step, resume: 1 } : step));
    gateway.brain.mover = async () => choose(done);
    await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "carry on with it" } });
    await near?.until((event) => event.type === "task" && event.task.request_text === "carry on with it" && event.task.status === "completed");
    expect(thoughts().at(-1)?.brief).toEqual(job.brief);
  });

  it("refuses strangers, broken jobs, and a computer that is not there", async () => {
    await arrive(false);
    expect((await call(gateway.base, "POST", "/v1/jobs/start", { body: job })).status).toBe(401);
    expect((await start({ ...job, goal: " " })).status).toBe(400);
    expect((await start(job)).status).toBe(409);
  });
});
