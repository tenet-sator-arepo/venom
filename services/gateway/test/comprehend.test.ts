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
  look: [],
  sources: [],
  missing: [],
  sureness: null,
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

  it("takes a job with several long files, a picture and the moments of a video, far past the usual 64 KB", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.comprehender = comprehendAs(understood);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "comprehend-3@venom.test", "comprehend secret word");
    const long = { name: "book.pdf", kind: "doc", parts: "12 parts, read in full", text: "é".repeat(15_000) };
    const picture = { name: "logo.png", kind: "image", parts: "an image", text: "", pictures: ["A".repeat(600_000)] };
    const video = { name: "demo.mp4", kind: "video", parts: "a video, 2:10 long", text: "", pictures: Array.from({ length: 7 }, () => "B".repeat(600_000)) };
    const big = { ...body, files: [long, long, long, picture, video], opened: [{ name: "book.pdf", part: 3, text: "Fees are 1 percent." }] };

    const reply = await call(gateway.base, "POST", "/v1/comprehend", { token, body: big });
    expect(reply.status).toBe(200);
    expect(gateway.brain.comprehended.at(-1)?.files).toHaveLength(5);
    expect(gateway.brain.comprehended.at(-1)?.files.flatMap((file) => file.pictures)).toHaveLength(8);
    expect(gateway.brain.comprehended.at(-1)?.opened).toEqual([{ name: "book.pdf", part: 3, text: "Fees are 1 percent." }]);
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
