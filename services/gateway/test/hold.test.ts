import { NextMove, Observation, type DeviceSession, type GatewayEvent, type MoveRequest, type ScreenMark, type ScreenMove, type TaskEvent } from "@venom/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { answerWith, choose, handToLoop, handToLoopDirect, hearAs, type ScriptedMove } from "../src/testing.ts";
import { actingDevice, type ActingDevice } from "./acting-device.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

type Script = (request: MoveRequest, time: number) => ScriptedMove | Promise<ScriptedMove>;

const report = "write the report";
const mail = "open my mail";
const back = `Back to "${report}", buddy.`;
const never = new Promise<never>(() => undefined);
const order: ScreenMark = { id: 1, kind: "button", name: "Place your order", editable: false, password: false, box: { x: 1000, y: 700, width: 120, height: 30 } };
const look = () => Observation.parse({ picture: "aGk=", width: 1280, height: 800, window: "Report - Word", app: "Word", marks: [order], focused: null });
const make = (move: ScreenMove, intent = "Go on"): ScriptedMove => ({ seen: "A page is open.", next: { kind: "move", intent, effects: [], move } });
const press = (key: "tab" | "enter" | "escape") => make({ name: "key", key }, `Press ${key}`);
const done: ScriptedMove = { seen: "It is there.", next: { kind: "done", answer: "It is all there." } };
const untilBack: Script = (request) => (request.back_from === null ? never : done);

let environment: Environment;
let gateway: RunningGateway;
let near: ActingDevice;
let here: DeviceSession;
let accounts = 0;

const post = (path: string, body: unknown) => call(gateway.base, "POST", path, { token: here.device_token, body });
const say = async (text: string, spoken = false) => ((await (await post("/v1/messages", { text, spoken })).json()) as { request_id: string }).request_id;
const about = (text: string, status: TaskEvent["task"]["status"]) => (event: GatewayEvent): event is TaskEvent => event.type === "task" && event.task.request_text === text && event.task.status === status;
const idOf = (text: string) => near.events.find(about(text, "running"))?.task.id ?? "";
const stop = (text: string) => post("/v1/stop", { stop_id: crypto.randomUUID(), scope: { kind: "task", task_id: idOf(text) } });
const words = () => near.events.flatMap((event) => (event.type === "message" && event.message.speaker === "venom" ? [event.message.text] : []));
const thoughts = (goal: string) => gateway.brain.moves.filter((request) => request.account_id === here.device.account_id && request.goal === goal);
const keys = () => near.moves.map(({ move }) => (move.name === "key" ? move.key : move.name));
const settled = () => new Promise((resolve) => setTimeout(resolve, 150));

async function arrive(scripts: Readonly<Record<string, Script>>): Promise<void> {
  accounts += 1;
  here = await signUpOverHttp(gateway.base, environment.mailer, `hold-${accounts}@venom.test`, "hold secret word");
  await call(gateway.base, "PUT", "/v1/devices/current/capabilities", { token: here.device_token, body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } } });
  near = await actingDevice(gateway.base, here, { screen: { look } });
  gateway.brain.script = handToLoop;
  gateway.brain.hearing = hearAs("job");
  gateway.brain.mover = async (request) => choose((await scripts[request.goal]?.(request, thoughts(request.goal).length)) ?? done);
}

async function ask(goal: string, times = 1): Promise<void> {
  await say(goal);
  await expect.poll(() => thoughts(goal).length).toBe(times);
}

beforeAll(async () => {
  environment = await createEnvironment();
  gateway = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { retryMs: 10 } });
});

afterEach(() => near.close());

afterAll(async () => {
  await gateway?.stop();
  await destroyEnvironment(environment);
});

describe("Hold and return", () => {
  it("holds a job while it thinks, does the new thing at once, then goes back by itself and says so", async () => {
    await arrive({ [report]: (_, time) => (time === 1 ? press("tab") : time === 2 ? never : time === 3 ? press("escape") : done), [mail]: (_, time) => (time === 1 ? press("enter") : done) });
    await ask(report, 2);
    await say(mail);
    await near.until(about(report, "completed"));
    await expect.poll(() => words().map((text) => text.split(". ")[0])).toEqual(["On it, buddy", "On it, buddy", "Done", back, "Done"]);
    expect(words()[1]).toBe(`On it, buddy. I'm holding "${report}" and I'll go back to it right after.`);
    expect(gateway.brain.judged.at(-1)).toMatchObject({ text: mail, goal: report });
    expect(keys()).toEqual(["tab", "enter", "escape"]);
    expect(thoughts(mail).map((request) => request.holding)).toEqual([report, report]);
    expect(thoughts(report).map((request) => request.back_from)).toEqual([null, null, mail, null]);
  });

  it("does not wait for the rest of a thought that is still being written", async () => {
    await arrive({});
    gateway.brain.mover = (request, started) => {
      if (request.goal === mail || request.back_from !== null) {
        return choose(done);
      }
      started?.(NextMove.parse(press("tab")));
      return never;
    };
    await say(report);
    await near.until((event) => event.type === "move" && event.move.status === "done");
    await say(mail);
    await near.until(about(report, "completed"));
    expect(keys()).toEqual(["tab"]);
  });

  it("lets the move it is making finish before the new job looks at the screen", async () => {
    await arrive({ [report]: (_, time) => (time === 1 ? make({ name: "pause", seconds: 1, download: false }) : done) });
    await say(report);
    await near.until(() => near.moves.length === 1);
    await say(mail);
    await near.until(() => near.looks.length === 2);
    expect(near.looks[1]?.task_id).toBe(idOf(mail));
    expect(near.reports.map((entry) => entry.outcome)).toEqual(["done"]);
  });

  it("makes a payment she approved only after the new job is done", async () => {
    const slow = Promise.withResolvers<ScriptedMove>();
    await arrive({ [report]: (_, time) => (time === 1 ? make({ name: "click", mark: 1, point: null, double: false }) : done), [mail]: () => slow.promise });
    await say(report);
    const asking = await near.until((event) => event.type === "move" && event.move.status === "asking");
    await ask(mail);
    const moveId = asking.type === "move" ? asking.move.id : "";
    expect((await post(`/v1/tasks/${idOf(report)}/moves/${moveId}/confirmation`, { decision: "approve" })).status).toBe(200);
    await settled();
    expect(keys()).toEqual([]);
    slow.resolve(done);
    await near.until(about(report, "completed"));
    expect(keys()).toEqual(["click"]);
  });

  it("asks its open question again when it comes back", async () => {
    await arrive({ [report]: (request) => (request.guidance.length > 0 ? done : { seen: "Two.", next: { kind: "ask", question: "Which week?", choices: ["This week"] } }) });
    await say(report);
    await near.until((event) => event.type === "task" && event.task.asking !== null);
    await say(mail);
    await expect.poll(words).toContain(`${back} Which week?`);
    await say("This week");
    await near.until(about(report, "completed"));
  });

  it("stops both when she says stop, and never mixes the words of one job into the other", async () => {
    await arrive({ [report]: untilBack, [mail]: untilBack });
    await ask(report);
    await ask(mail);
    await say("stop");
    await near.until(about(report, "stopped"));
    await settled();
    expect(words()).not.toContain(back);
    expect((await gateway.goals.carried(here.device.account_id, idOf(report)))?.said).toEqual(["stop"]);
  });

  it("goes back through the held jobs even when one in the middle is stopped", async () => {
    const slow = Promise.withResolvers<ScriptedMove>();
    await arrive({ [report]: untilBack, [mail]: untilBack, "tell Sam": () => slow.promise });
    await ask(report);
    await ask(mail);
    await ask("tell Sam");
    await stop(mail);
    await settled();
    expect(thoughts(report)).toHaveLength(1);
    slow.resolve(done);
    await near.until(about(report, "completed"));
    expect(words().filter((text) => text.startsWith("Back to"))).toEqual([back]);
  });

  it("finishes a small instruction first when she already says the next one", async () => {
    const slow = Promise.withResolvers<ScriptedMove>();
    await arrive({ "next box": (_, time) => (time === 1 ? slow.promise : done), "press enter": (_, time) => (time === 1 ? press("enter") : done) });
    gateway.brain.script = handToLoopDirect();
    await ask("next box");
    await say("press enter");
    await near.until(about("press enter", "running"));
    slow.resolve(press("tab"));
    await near.until(about("press enter", "completed"));
    expect(keys()).toEqual(["tab", "enter"]);
    expect(words().join()).not.toMatch(/holding|Back to/);
  });

  it("answers how far it is from what it really did, without stopping the job", async () => {
    const slow = Promise.withResolvers<ScriptedMove>();
    await arrive({ [report]: (_, time) => (time === 1 ? { ...press("tab"), title: "Report", steps: ["Open Word", "Write it"], on: 2 } : slow.promise) });
    await ask(report, 2);
    gateway.brain.hearing = hearAs("chat");
    gateway.brain.script = answerWith(() => "Word is open, buddy.");
    await say("how far are you?", true);
    await expect.poll(words).toContain("Word is open, buddy.");
    const job = { goal: report, title: "Report", held: false, did: ["Press tab"], moves: 1, checklist: [{ words: "Open Word", state: "done" }, { words: "Write it", state: "now" }] };
    expect(gateway.brain.requests.at(-1)).toMatchObject({ chat: true, spoken: true, working: [job] });
    slow.resolve(done);
    await near.until(about(report, "completed"));
    expect(near.events.some(about(report, "awaiting_confirmation"))).toBe(false);
    expect(thoughts(report).at(-1)?.guidance).toEqual([]);
  });
});
