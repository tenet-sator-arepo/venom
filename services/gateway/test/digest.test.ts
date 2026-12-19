import { DigestReply, PowerStatus } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { digestAs } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const powerOf = async (gateway: RunningGateway, token: string) => PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json());

describe("reading one part of a long file", () => {
  it("sums up a full part and spends power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    gateway.brain.digester = digestAs({ gist: "Fees are 1 percent.", sections: ["Fees"] });
    const email = "digest-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "digest secret word");
    const body = { name: "wallet.pdf", part: 2, of: 5, text: "é".repeat(14_000) };

    const free = await call(gateway.base, "POST", "/v1/digest", { token, body });
    expect(DigestReply.parse(await free.json())).toMatchObject({ type: "digested", digest: { sections: ["Fees"] } });
    expect(gateway.brain.digested).toMatchObject([{ name: "wallet.pdf", part: 2, of: 5 }]);
    expect((await powerOf(gateway, token)).free_used_today).toBe(0);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    const paid = await call(gateway.base, "POST", "/v1/digest", { token, body });
    expect(DigestReply.parse(await paid.json())).toMatchObject({ type: "digested" });
    expect((await powerOf(gateway, token)).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("refuses a stranger, an empty part and a part past the last one", async () => {
    const gateway = await startGateway(environment);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "digest-2@venom.test", "digest secret word");
    const body = { name: "wallet.pdf", part: 1, of: 1, text: "Fees." };

    expect((await call(gateway.base, "POST", "/v1/digest", { body })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/digest", { token, body: { ...body, text: "" } })).status).toBe(400);
    expect((await call(gateway.base, "POST", "/v1/digest", { token, body: { ...body, part: 41 } })).status).toBe(400);
    await gateway.stop();
  });
});
