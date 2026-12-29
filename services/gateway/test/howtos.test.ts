import { HowTo, HowToApplied, HowToList, HowToTaught, Observation, type DeviceSession, type TaughtHowTo, type GatewayEvent, type MessageEvent, type MoveRequest, type TaskEvent, type TurnRequest } from "@venom/contracts";
import { encode } from "jpeg-js";
import { setTimeout as rest } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { howToWords } from "../src/routes/howtos.ts";
import { handToLoop, movesWith, teachWith, type ScriptedMove as NextMove } from "../src/testing.ts";
import { actingDevice, type ActingDevice } from "./acting-device.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;
let gateway: RunningGateway;
let here: DeviceSession;
let stranger: DeviceSession;
let near: ActingDevice;

const width = 64;
const height = 40;
const picture = encode({ data: Buffer.alloc(width * height * 4, 90), width, height }, 80).data.toString("base64");

const opening: NextMove = { seen: "The desktop is showing.", next: { kind: "move", intent: "Open the Calculator app.", effects: [], move: { name: "open", app: "Calculator", open: null, profile: null, window: null } } };
const typing: NextMove = { seen: "Calculator is open.", next: { kind: "move", intent: "Type the sum.", effects: [], move: { name: "type", text: "1+2+3", mark: null, enter: false } } };
const pressing: NextMove = { seen: "The sum is typed.", next: { kind: "move", intent: "Press Enter to see the total.", effects: [], move: { name: "key", key: "enter" } } };
const finished: NextMove = { seen: "The total is 6.", next: { kind: "done", answer: "The total is 6." } };

beforeAll(async () => {
  environment = await createEnvironment();
  gateway = await startGateway(environment, { commandGraceMs: 2000, loopLimits: { retryMs: 10 } });
  gateway.brain.script = handToLoop;
  here = await signUpOverHttp(gateway.base, environment.mailer, "howtos@venom.test", "howtos secret word");
  stranger = await signUpOverHttp(gateway.base, environment.mailer, "howtos-stranger@venom.test", "stranger secret word");
  const response = await call(gateway.base, "PUT", "/v1/devices/current/capabilities", {
    token: here.device_token,
    body: { device_id: here.device.id, capabilities: { ...here.device.capabilities, screen_control: true } },
  });
  expect(response.status).toBe(200);
  near = await actingDevice(gateway.base, here, {
    screen: { look: () => Observation.parse({ picture, width, height, window: "Calculator", app: "Calculator", marks: [], focused: null }) },
  });
});

afterAll(async () => {
  near?.close();
  await gateway?.stop();
  await destroyEnvironment(environment);
});

function completedGoal(event: GatewayEvent): event is TaskEvent {
  return event.type === "task" && event.task.kind === "goal" && event.task.status === "completed";
}

function venom(kind: MessageEvent["message"]["kind"], starts: string) {
  return (event: GatewayEvent): event is MessageEvent =>
    event.type === "message" && event.message.speaker === "venom" && event.message.kind === kind && event.message.text.startsWith(starts);
}

function completedTask(taskId: string) {
  return (event: GatewayEvent): event is TaskEvent => event.type === "task" && event.task.id === taskId && event.task.status === "completed";
}

async function learned(text: string): Promise<HowTo> {
  gateway.brain.mover = movesWith([opening, typing, pressing, finished]);
  expect((await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text } })).status).toBe(202);
  const done = (await near.until((event) => completedGoal(event) && event.task.request_text === text)) as TaskEvent;
  const saved = await call(gateway.base, "POST", "/v1/howtos", { token: here.device_token, body: { task_id: done.task.id } });
  expect(saved.status).toBe(201);
  return HowTo.parse(await saved.json());
}

function recording(choices: readonly NextMove[]): MoveRequest[] {
  const asked: MoveRequest[] = [];
  const script = movesWith(choices);
  gateway.brain.mover = (request) => {
    asked.push(request);
    return script(request);
  };
  return asked;
}

async function listed(token: string): Promise<HowToList> {
  return HowToList.parse(await (await call(gateway.base, "GET", "/v1/howtos", { token })).json());
}

describe("how-tos: VENOM keeps the way it did a job", () => {
  it("saves a finished job as a named how-to with its steps, tells every window, and only once", async () => {
    gateway.brain.mover = movesWith([opening, typing, pressing, finished]);
    const sent = await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "Open Calculator and add 1+2+3." } });
    expect(sent.status).toBe(202);
    const done = (await near.until(completedGoal)) as TaskEvent;

    expect((await call(gateway.base, "POST", "/v1/howtos", { token: stranger.device_token, body: { task_id: done.task.id } })).status).toBe(404);

    const saved = await call(gateway.base, "POST", "/v1/howtos", { token: here.device_token, body: { task_id: done.task.id } });
    expect(saved.status).toBe(201);
    const howto = HowTo.parse(await saved.json());
    expect(howto).toMatchObject({ name: "Open Calculator and add 1+2+3", app: "Calculator", learned: "job", task_id: done.task.id, applied: 0, pinned: false });
    expect(howto.steps.map((step) => [step.number, step.kind, step.label, step.said, step.note])).toEqual([
      [1, "open", "Calculator", "Open the Calculator app.", null],
      [2, "type", "“1+2+3”", "Type the sum.", null],
      [3, "key", "Enter", "Press Enter to see the total.", null],
    ]);
    await near.until((event) => event.type === "howto" && event.howto.id === howto.id);

    const again = await call(gateway.base, "POST", "/v1/howtos", { token: here.device_token, body: { task_id: done.task.id } });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { message: string }).message).toBe(howToWords.exists);
    expect((await listed(here.device_token)).howtos.map((item) => item.id)).toEqual([howto.id]);
    expect((await listed(stranger.device_token)).howtos).toEqual([]);
  });

  it("renames, pins and notes a step, and forgets it for good, only for its own account", async () => {
    const [howto] = (await listed(here.device_token)).howtos;
    const id = howto?.id ?? "";

    expect((await call(gateway.base, "PATCH", `/v1/howtos/${id}`, { token: stranger.device_token, body: { pinned: true } })).status).toBe(404);
    expect((await call(gateway.base, "PATCH", `/v1/howtos/${id}`, { token: here.device_token, body: {} })).status).toBe(400);

    const renamed = HowTo.parse(await (await call(gateway.base, "PATCH", `/v1/howtos/${id}`, { token: here.device_token, body: { name: "Add numbers", pinned: true } })).json());
    expect(renamed).toMatchObject({ name: "Add numbers", pinned: true });

    const noted = await call(gateway.base, "PUT", `/v1/howtos/${id}/steps/2/note`, { token: here.device_token, body: { note: "Use the keyboard, not the buttons." } });
    expect(noted.status).toBe(200);
    expect(HowTo.parse(await noted.json()).steps.map((step) => step.note)).toEqual([null, "Use the keyboard, not the buttons.", null]);
    expect((await call(gateway.base, "PUT", `/v1/howtos/${id}/steps/9/note`, { token: here.device_token, body: { note: "x" } })).status).toBe(404);
    expect((await call(gateway.base, "PUT", `/v1/howtos/${id}/steps/2/note`, { token: here.device_token, body: { note: "  " } })).status).toBe(400);

    const forgotten = await call(gateway.base, "DELETE", `/v1/howtos/${id}`, { token: here.device_token });
    expect(forgotten.status).toBe(204);
    await near.until((event) => event.type === "howto_removed" && event.howto_id === id);
    await near.until((event) => event.type === "howto" && event.howto.id === id && event.howto.steps[1]?.note !== null);
    expect((await listed(here.device_token)).howtos).toEqual([]);
    expect((await call(gateway.base, "DELETE", `/v1/howtos/${id}`, { token: here.device_token })).status).toBe(404);
  });

  it("refuses a job that is gone, still going, or did not finish well, in plain words", async () => {
    const missing = await call(gateway.base, "POST", "/v1/howtos", { token: here.device_token, body: { task_id: "0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e00" } });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { message: string }).message).toBe(howToWords.jobGone);

    gateway.brain.mover = movesWith([opening, { seen: "Calculator is open.", next: { kind: "cannot", reason: "The buttons did not answer." } }]);
    const text = "Open Calculator and add 8+8.";
    expect((await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text } })).status).toBe(202);
    const failed = (await near.until((event) => event.type === "task" && event.task.request_text === text && event.task.status === "failed")) as TaskEvent;
    const refused = await call(gateway.base, "POST", "/v1/howtos", { token: here.device_token, body: { task_id: failed.task.id } });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { message: string }).message).toBe(howToWords.notWorked);
  });
});

describe("how-tos: Apply runs one, and the ring counts real runs", () => {
  it("applies a how-to on the In use computer, thinks from the first noted step on, and counts it as worked", async () => {
    const howto = await learned("Open Calculator and add 4+5.");
    await call(gateway.base, "PUT", `/v1/howtos/${howto.id}/steps/2/note`, { token: here.device_token, body: { note: "Click the buttons one at a time." } });

    expect((await call(gateway.base, "POST", `/v1/howtos/${howto.id}/apply`, { token: stranger.device_token, body: {} })).status).toBe(404);
    expect((await call(gateway.base, "POST", "/v1/howtos/0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e00/apply", { token: here.device_token, body: {} })).status).toBe(404);

    const asked = recording([typing, pressing, finished]);
    const moved = near.moves.length;
    const applied = await call(gateway.base, "POST", `/v1/howtos/${howto.id}/apply`, { token: here.device_token, body: {} });
    expect(applied.status).toBe(201);
    const { task, howto: counted } = HowToApplied.parse(await applied.json());
    expect(task).toMatchObject({ kind: "goal", request_text: "Open Calculator and add 4+5", target_device_id: here.device.id });
    expect(counted).toMatchObject({ applied: 1, worked: 0 });

    const told = (await near.until(venom("report", "On it, buddy. I am applying your how-to"))) as MessageEvent;
    expect(told.message.task_id).toBe(task.id);
    expect(told.message.text).toContain(`"Open Calculator and add 4+5" on ${here.device.name}.`);
    await near.until(completedTask(task.id));
    const worked = await near.until((event) => event.type === "howto" && event.howto.id === howto.id && event.howto.worked === 1);
    expect(worked.type === "howto" && worked.howto.applied).toBe(1);

    expect(asked).toHaveLength(3);
    expect(asked[0]?.moves.map((move) => move.move.name)).toEqual(["open"]);
    expect(asked[0]?.howto).toEqual({
      name: "Open Calculator and add 4+5",
      step_by_step: false,
      steps: [
        { number: 1, kind: "open", label: "Calculator", said: "Open the Calculator app.", note: null },
        { number: 2, kind: "type", label: "“1+2+3”", said: "Type the sum.", note: "Click the buttons one at a time." },
        { number: 3, kind: "key", label: "Enter", said: "Press Enter to see the total.", note: null },
      ],
    });
    expect(near.moves.slice(moved).map((command) => [command.move.name, command.confirmed])).toEqual([["open", false], ["type", false], ["key", false]]);
  });

  it("goes step by step when asked: VENOM asks before every move, and a no stops the job without counting it", async () => {
    const [howto] = (await listed(here.device_token)).howtos.filter((item) => item.name === "Open Calculator and add 4+5");
    const id = howto?.id ?? "";
    recording([typing, pressing, finished]);
    const moved = near.moves.length;
    const applied = HowToApplied.parse(await (await call(gateway.base, "POST", `/v1/howtos/${id}/apply`, { token: here.device_token, body: { step_by_step: true } })).json());
    await near.until(venom("report", "On it, buddy. I am applying your how-to"));

    const first = (await near.until((event) => venom("question", "Quick check, buddy.")(event) && event.message.task_id === applied.task.id)) as MessageEvent;
    expect(first.message.text).toContain("Next I would open the Calculator app on ");
    expect(first.message.text).toContain("You asked me to go step by step.");
    expect(near.moves.length).toBe(moved);
    await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "yes" } });

    const second = (await near.until((event) => venom("question", "Quick check, buddy.")(event) && event.message.task_id === applied.task.id && event.message.id !== first.message.id)) as MessageEvent;
    expect(second.message.text).toContain("Next I would type the sum on ");
    await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: "no" } });

    await near.until((event) => event.type === "task" && event.task.id === applied.task.id && event.task.status === "cancelled");
    expect(near.moves.slice(moved).map((command) => [command.move.name, command.confirmed])).toEqual([["open", true]]);
    const after = (await listed(here.device_token)).howtos.find((item) => item.id === id);
    expect(after).toMatchObject({ applied: 2, worked: 1 });
  });

  it("replays a how-to it knows by heart: every step made exactly, and only one look from the thinker at the end", async () => {
    const howto = await learned("Open Calculator and add 6+7.");
    const asked = recording([finished]);
    const moved = near.moves.length;
    const applied = HowToApplied.parse(await (await call(gateway.base, "POST", `/v1/howtos/${howto.id}/apply`, { token: here.device_token, body: {} })).json());
    const told = (await near.until(venom("report", "On it, buddy. I am applying your how-to"))) as MessageEvent;
    expect(told.message.text).toContain("I know your steps by heart");
    await near.until(completedTask(applied.task.id));

    expect(asked).toHaveLength(1);
    expect(asked[0]?.moves.map((move) => [move.move.name, move.outcome])).toEqual([["open", "done"], ["type", "done"], ["key", "done"]]);
    expect(near.moves.slice(moved).map((command) => [command.move.name, command.confirmed])).toEqual([["open", false], ["type", false], ["key", false]]);
    await near.until((event) => event.type === "howto" && event.howto.id === howto.id && event.howto.worked === 1);
  });
});

describe("how-tos: she asks for one in her own words, or teaches one by typing", () => {
  it("applies the how-to the understanding picked from her chat words, with her changes as the goal", async () => {
    const howto = await learned("Open Calculator and add 2+9.");
    gateway.brain.script = (request) => {
      const offered = request.howtos.find((choice) => choice.name === howto.name);
      return [{ type: "done", intent: "task", text: request.text, document: null, plan: null, howto: offered === undefined ? undefined : { number: offered.number, step_by_step: false }, model: null, usage: { input_tokens: 300, output_tokens: 8, cost_micro_usd: 400 } }];
    };
    recording([finished]);
    const text = "do my calculator thing again but with 3+3";
    try {
      expect((await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text } })).status).toBe(202);
      const told = (await near.until((event) => venom("report", "On it, buddy. I am applying your how-to")(event) && event.message.text.includes(`"${howto.name}" on ${here.device.name}.`))) as MessageEvent;
      const started = (await near.until((event) => event.type === "task" && event.task.request_text === text)) as TaskEvent;
      expect(told.message.task_id).toBe(started.task.id);
      await near.until((event) => event.type === "howto" && event.howto.id === howto.id && event.howto.applied === 1);
      await near.until(completedTask(started.task.id));
      expect(gateway.brain.requests.at(-1)?.howtos.some((choice) => choice.name === howto.name && choice.app === "Calculator")).toBe(true);
    } finally {
      gateway.brain.script = handToLoop;
    }
  });

  it("keeps a finished job only when she saves it, then does the same job by heart, and follows it only as a guide when she changes it", async () => {
    gateway.brain.mover = movesWith([opening, typing, pressing, finished]);
    const first = "Open Calculator and find 1+2+3.";
    expect((await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: first } })).status).toBe(202);
    const done = (await near.until((event) => completedGoal(event) && event.task.request_text === first)) as TaskEvent;
    await rest(600);
    expect((await listed(here.device_token)).howtos.filter((howto) => howto.task_id === done.task.id)).toEqual([]);
    const saved = await call(gateway.base, "POST", "/v1/howtos", { token: here.device_token, body: { task_id: done.task.id } });
    expect(saved.status).toBe(201);
    const kept = { howto: HowTo.parse(await saved.json()) };
    expect(kept.howto.steps.map((step) => step.kind)).toEqual(["open", "type", "key"]);

    const pick = (changed: boolean) => (request: TurnRequest) => {
      const offered = request.howtos.find((choice) => choice.name === kept.howto.name);
      return [{ type: "done" as const, intent: "task" as const, text: request.text, document: null, plan: null, howto: offered === undefined ? undefined : { number: offered.number, step_by_step: false, changed }, model: null, usage: { input_tokens: 300, output_tokens: 8, cost_micro_usd: 400 } }];
    };
    try {
      gateway.brain.script = pick(false);
      const asked = recording([finished]);
      const again = "find 1+2+3 in Calculator again";
      expect((await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: again } })).status).toBe(202);
      const repeated = (await near.until((event) => completedGoal(event) && event.task.request_text === again)) as TaskEvent;
      expect(repeated.task.by_heart).toBe(3);
      expect(repeated.task.title).toBe(kept.howto.name);
      expect(asked).toHaveLength(1);

      gateway.brain.script = pick(true);
      const guided = recording([opening, typing, pressing, finished]);
      const changed = "find 4+5+6 in Calculator";
      expect((await call(gateway.base, "POST", "/v1/messages", { token: here.device_token, body: { text: changed } })).status).toBe(202);
      const followed = (await near.until((event) => completedGoal(event) && event.task.request_text === changed)) as TaskEvent;
      expect(followed.task.by_heart).toBe(0);
      expect(guided).toHaveLength(4);
      expect(guided[0]?.howto?.name).toBe(kept.howto.name);
    } finally {
      gateway.brain.script = handToLoop;
    }
  });

  it("drafts a how-to from free words, charges the thinking, and keeps it only when she saves it", async () => {
    const draft: TaughtHowTo = {
      name: "Sum in Calculator",
      app: "Calculator",
      steps: [
        { kind: "open", label: "Calculator", said: "Open Calculator" },
        { kind: "type", label: "Type 25*4", said: "Type 25*4 and press Enter" },
      ],
      question: null,
    };
    gateway.brain.teacher = teachWith(draft);
    const before = (await listed(here.device_token)).howtos.length;
    const said = [{ speaker: "user", text: "calc, 25 times 4 pls" }];

    expect((await call(gateway.base, "POST", "/v1/howtos/teach", { token: here.device_token, body: { said: [{ speaker: "venom", text: "Hi" }] } })).status).toBe(400);
    const taught = await call(gateway.base, "POST", "/v1/howtos/teach", { token: here.device_token, body: { said } });
    expect(taught.status).toBe(200);
    expect(HowToTaught.parse(await taught.json()).draft).toEqual(draft);
    expect(gateway.brain.lessons.at(-1)).toMatchObject({ account_id: here.device.account_id, said, draft: null });
    await near.until((event) => event.type === "power");
    expect((await listed(here.device_token)).howtos).toHaveLength(before);

    expect((await call(gateway.base, "POST", "/v1/howtos/taught", { token: here.device_token, body: { name: "Empty", app: null, steps: [] } })).status).toBe(400);
    const kept = await call(gateway.base, "POST", "/v1/howtos/taught", { token: here.device_token, body: { name: draft.name, app: draft.app, steps: draft.steps } });
    expect(kept.status).toBe(201);
    const howto = HowTo.parse(await kept.json());
    expect(howto).toMatchObject({ name: "Sum in Calculator", app: "Calculator", learned: "tell", task_id: null, applied: 0 });
    expect(howto.steps).toEqual([
      { number: 1, kind: "open", label: "Calculator", said: "Open Calculator", note: null },
      { number: 2, kind: "type", label: "Type 25*4", said: "Type 25*4 and press Enter", note: null },
    ]);
    await near.until((event) => event.type === "howto" && event.howto.id === howto.id);
    expect((await listed(stranger.device_token)).howtos).toEqual([]);
  });

  it("says plainly when the thinking could not draft the steps, and saves nothing", async () => {
    gateway.brain.teacher = () => ({ type: "failed", reason: "unavailable", detail: "The model service could not be reached." });
    const before = (await listed(here.device_token)).howtos.length;
    const failed = await call(gateway.base, "POST", "/v1/howtos/teach", { token: here.device_token, body: { said: [{ speaker: "user", text: "open my news" }] } });
    expect(failed.status).toBe(503);
    expect(((await failed.json()) as { message: string }).message).toBe(howToWords.notTaught);
    expect((await listed(here.device_token)).howtos).toHaveLength(before);
  });
});
