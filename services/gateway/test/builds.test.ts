import { BlueprintReply, CraftReply, PowerStatus, SetupReply, type Blueprint, type CraftAction } from "@venom/contracts";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BrainError } from "../src/brain.ts";
import { answerPatiently } from "../src/patient.ts";
import { scriptedUsage } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const blueprint: Blueprint = { kind: "build", name: "Wallet", stack: "TypeScript", run: "pnpm start", facts: [], parts: [{ name: "Core", result: "Works", pieces: [{ name: "Setup", task: "Set up", proof: "Tests pass", needs: [] }] }], needs: [], remains: [], ideas: [], drop: [] };
const plan = { job: "Build the wallet.", notes: "", sources: [{ name: "wallet.pdf", text: "Fees are 1 percent." }], adding: { words: "Add receipts", plan: "1.1 [finished] Setup" } };
const work = { role: "builder", job: "Build the wallet.", stack: "TypeScript", run: "pnpm start", facts: [], part: "Core", piece: blueprint.parts[0]?.pieces[0], finished: [], tree: "", keys: [], feedback: null, history: [], pictures: ["A".repeat(700_000), "B".repeat(700_000), "C".repeat(700_000), "D".repeat(700_000), "E".repeat(700_000), "F".repeat(700_000), "G".repeat(700_000), "H".repeat(700_000)] };
const run = (command: string): CraftAction => ({ kind: "run", command, seconds: 5 });

describe("the workshop's thinking through the gateway", () => {
  it("plans with every source and spends power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    gateway.brain.planner = () => ({ type: "planned", blueprint, model: "scripted", usage: scriptedUsage });
    const email = "builds-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "builds secret word");
    const reply = await call(gateway.base, "POST", "/v1/builds/plan", { token, body: plan });
    expect(BlueprintReply.parse(await reply.json())).toMatchObject({ type: "planned", blueprint: { name: "Wallet" } });
    expect(gateway.brain.blueprinted).toMatchObject([plan]);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    await (await call(gateway.base, "POST", "/v1/builds/plan", { token, body: plan })).json();
    expect(PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json()).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("prepares the ways to make a job from what is on her computer, for her alone", async () => {
    const gateway = await startGateway(environment);
    const setup = { have: ["Blender"], ways: [{ name: "In Blender", why: "You can turn it around.", program: "Blender", missing: null }], gets: [] };
    gateway.brain.preparer = () => ({ type: "ready", setup, model: "scripted", usage: scriptedUsage });
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "builds-4@venom.test", "builds secret word");
    const body = { job: "Model a chair.", notes: "", computer: "Programs: Blender." };
    expect(SetupReply.parse(await (await call(gateway.base, "POST", "/v1/builds/setup", { token, body })).json())).toMatchObject({ type: "ready", setup });
    expect(gateway.brain.prepared).toMatchObject([body]);
    expect((await call(gateway.base, "POST", "/v1/builds/setup", { body })).status).toBe(401);
    await gateway.stop();
  });

  it("holds an install to the same rules as a command", async () => {
    const gateway = await startGateway(environment);
    const get: CraftAction = { kind: "get", name: "Krita", why: "To draw.", command: "winget install KDE.Krita", seconds: 60 };
    gateway.brain.crafter = () => ({ type: "crafted", craft: { say: "Working", actions: [{ ...get, command: "Remove-Item -Recurse C:\\" }, get], done: null, verdict: null }, refused: [], model: "scripted", usage: scriptedUsage });
    gateway.brain.guardian = (asked) => ({ type: "guarded", rule: asked.move.startsWith("Install Krita") ? 1 : null, model: "scripted", usage: scriptedUsage });
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "builds-5@venom.test", "builds secret word");
    await call(gateway.base, "POST", "/v1/rules", { token, body: { words: "Never install drawing programs." } });
    expect(CraftReply.parse(await (await call(gateway.base, "POST", "/v1/builds/craft", { token, body: work })).json())).toMatchObject({ refused: [{ action: 0 }, { action: 1 }] });
    await gateway.stop();
  });

  it("refuses a ruinous command and one against her own rule, and lets the rest through", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.crafter = () => ({ type: "crafted", craft: { say: "Working", actions: [run("Remove-Item -Recurse C:\\"), run("npm test"), run("git push"), { kind: "write", path: "a.ts", content: "" }], done: null, verdict: null }, refused: [], model: "scripted", usage: scriptedUsage });
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "builds-2@venom.test", "builds secret word");
    const craft = async () => CraftReply.parse(await (await call(gateway.base, "POST", "/v1/builds/craft", { token, body: work })).json());
    expect(await craft()).toMatchObject({ type: "crafted", refused: [{ action: 0 }] });
    expect(gateway.brain.guarded).toHaveLength(0);

    await call(gateway.base, "POST", "/v1/rules", { token, body: { words: "Never push my code anywhere." } });
    gateway.brain.guardian = (asked) => ({ type: "guarded", rule: asked.move.includes("git push") ? 1 : null, model: "scripted", usage: scriptedUsage });
    expect(await craft()).toMatchObject({ refused: [{ action: 0 }, { action: 2, because: "Her own rule says: Never push my code anywhere." }] });

    gateway.brain.guardian = () => ({ type: "failed", reason: "internal", detail: "no" });
    const unsure = await craft();
    expect(unsure.type === "crafted" && unsure.refused.map((no) => no.action)).toEqual([0, 1, 2]);
    await gateway.stop();
  });

  it("says what holds a job back, and nothing when the models are only busy", async () => {
    const gateway = await startGateway(environment);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "builds-6@venom.test", "builds secret word");
    const ask = async (): Promise<unknown> => (await call(gateway.base, "GET", "/v1/builds/doctor", { token })).json();
    gateway.brain.doctored = { blocker: "key", balance: null };
    expect(await ask()).toEqual({ blocker: { kind: "key", task_id: null, balance: null } });
    gateway.brain.doctored = { blocker: "models", balance: 3 };
    expect(await ask()).toEqual({ blocker: null });
    gateway.brain.doctored = "unreachable";
    expect(await ask()).toMatchObject({ blocker: { kind: "brain" } });
    expect((await call(gateway.base, "GET", "/v1/builds/doctor", {})).status).toBe(401);
    await gateway.stop();
  });

  it("answers a failed thought plainly, and lets nobody in without signing in", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.crafter = () => {
      throw new BrainError("timeout");
    };
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "builds-3@venom.test", "builds secret word");
    expect(CraftReply.parse(await (await call(gateway.base, "POST", "/v1/builds/craft", { token, body: work })).json())).toMatchObject({ type: "failed" });
    expect((await call(gateway.base, "POST", "/v1/builds/craft", { body: work })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/builds/craft", { token, body: { ...work, role: "owner" } })).status).toBe(400);
    await gateway.stop();
  });

  it("keeps the line alive during a long thought, and stops thinking when she leaves", async () => {
    const app = Fastify({ forceCloseConnections: true });
    let left = false;
    app.get("/slow", (_request, reply) => answerPatiently(reply, () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 120)), 25));
    app.get("/gone", (_request, reply) => answerPatiently(reply, (signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve((left = true)))), 10));
    const base = await app.listen({ port: 0, host: "127.0.0.1" });
    const text = await (await fetch(`${base}/slow`)).text();
    expect(text).toMatch(/^ {3,}\{"ok":true\}$/u);
    await fetch(`${base}/gone`, { signal: AbortSignal.timeout(60) }).then((reply) => reply.text()).catch(() => undefined);
    await expect.poll(() => left).toBe(true);
    await app.close();
  });
});
