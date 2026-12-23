import { PowerStatus, SearchReply } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchAs } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const powerOf = async (gateway: RunningGateway, token: string) => PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json());

const searched = { found: [{ title: "BandLab basics", url: "https://www.bandlab.com/learn", why: "Shows the mixer." }] };

describe("searching the web for a job", () => {
  it("hands the job and what to look for to the brain and spends power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    gateway.brain.searcher = searchAs(searched);
    const email = "search-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "search secret word");
    const body = { job: "Make a lo-fi beat on BandLab", query: "BandLab beginner guide" };

    const free = await call(gateway.base, "POST", "/v1/search", { token, body });
    expect(SearchReply.parse(await free.json())).toMatchObject({ type: "searched", searched });
    expect(gateway.brain.searched).toMatchObject([body]);
    expect((await powerOf(gateway, token)).free_used_today).toBe(0);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    const paid = await call(gateway.base, "POST", "/v1/search", { token, body });
    expect(SearchReply.parse(await paid.json())).toMatchObject({ type: "searched" });
    expect((await powerOf(gateway, token)).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("refuses a stranger and a search with nothing to look for", async () => {
    const gateway = await startGateway(environment);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "search-2@venom.test", "search secret word");

    expect((await call(gateway.base, "POST", "/v1/search", { body: { job: "Learn it", query: "BandLab" } })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/search", { token, body: { job: "Learn it", query: "" } })).status).toBe(400);
    expect(gateway.brain.searched).toEqual([]);
    await gateway.stop();
  });
});
