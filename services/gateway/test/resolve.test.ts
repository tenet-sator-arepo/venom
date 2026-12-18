import { PowerStatus, ResolveReply } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveAs } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const powerOf = async (gateway: RunningGateway, token: string) => PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json());

describe("resolving the folder she means", () => {
  it("picks the folder from the list and spends power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    gateway.brain.resolver = resolveAs(2);
    const email = "resolve-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "resolve secret word");
    const body = { asked: "ovena on my desktop", folders: ["Reports", "Ovenna", "Taxes"] };

    const free = await call(gateway.base, "POST", "/v1/resolve", { token, body });
    expect(ResolveReply.parse(await free.json())).toMatchObject({ type: "resolved", choice: 2 });
    expect(gateway.brain.resolved).toMatchObject([{ asked: "ovena on my desktop", folders: ["Reports", "Ovenna", "Taxes"] }]);
    expect((await powerOf(gateway, token)).free_used_today).toBe(0);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    const paid = await call(gateway.base, "POST", "/v1/resolve", { token, body });
    expect(ResolveReply.parse(await paid.json())).toMatchObject({ type: "resolved", choice: 2 });
    expect((await powerOf(gateway, token)).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("says none when nothing fits, refuses a stranger and an empty list", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.resolver = resolveAs(null);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "resolve-2@venom.test", "resolve secret word");

    const none = await call(gateway.base, "POST", "/v1/resolve", { token, body: { asked: "holiday photos", folders: ["Reports", "Taxes"] } });
    expect(ResolveReply.parse(await none.json())).toMatchObject({ type: "resolved", choice: null });
    expect((await call(gateway.base, "POST", "/v1/resolve", { body: { asked: "x", folders: ["A"] } })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/resolve", { token, body: { asked: "x", folders: [] } })).status).toBe(400);
    await gateway.stop();
  });
});
