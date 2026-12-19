import { ComprehendReply, PowerStatus, type Comprehension } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comprehendAs } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const powerOf = async (gateway: RunningGateway, token: string) => PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json());

const understood: Comprehension = {
  goal: "You want one page that sums up the wallet documentation.",
  steps: ["Read every page.", "Write one page."],
  deliverable: "A one page summary",
  sure: 82,
  files: [{ name: "wallet.pdf", about: "How the wallet pays merchants.", points: ["Pays merchants"], sections: ["What Ovenna is"] }],
  open: [{ question: "Word file or PDF?", choices: ["Word file", "PDF"] }],
  reply: null,
};

const body = {
  job: "Write me a one page summary of the wallet documentation.",
  files: [{ name: "wallet.pdf", kind: "doc", parts: "7 pages", text: "What Ovenna is. A wallet for paying merchants." }],
  notes: ["Plain words only."],
  talk: [{ speaker: "user", text: "Will you keep it to one page?" }],
};

describe("understanding a job before it starts", () => {
  it("hands the job, files, notes and talk to the brain and spends power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    gateway.brain.comprehender = comprehendAs(understood);
    const email = "comprehend-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "comprehend secret word");

    const free = await call(gateway.base, "POST", "/v1/comprehend", { token, body });
    expect(ComprehendReply.parse(await free.json())).toMatchObject({ type: "comprehended", understanding: { sure: 82 } });
    expect(gateway.brain.comprehended).toMatchObject([body]);
    expect((await powerOf(gateway, token)).free_used_today).toBe(0);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    const paid = await call(gateway.base, "POST", "/v1/comprehend", { token, body });
    expect(ComprehendReply.parse(await paid.json())).toMatchObject({ type: "comprehended" });
    expect((await powerOf(gateway, token)).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("refuses a stranger and a job with no words", async () => {
    const gateway = await startGateway(environment);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "comprehend-2@venom.test", "comprehend secret word");

    expect((await call(gateway.base, "POST", "/v1/comprehend", { body })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/comprehend", { token, body: { ...body, job: "" } })).status).toBe(400);
    await gateway.stop();
  });
});
