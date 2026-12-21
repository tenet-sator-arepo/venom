import { PowerStatus, WatchReply } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { watchAs } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const powerOf = async (gateway: RunningGateway, token: string) => PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json());

const watched = { about: "How to make a pivot table.", length: "12:40", moments: [{ at: "1:05", seen: "Insert, PivotTable", said: "First pick your data" }], words: [], heard: true };

describe("watching a video for a job", () => {
  it("hands a YouTube link to the brain and spends power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    gateway.brain.watcher = watchAs(watched);
    const email = "watch-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "watch secret word");
    const body = { job: "Build the sales pivot table", name: "Pivot tables in 10 minutes", video: "https://www.youtube.com/watch?v=pivot42" };

    const free = await call(gateway.base, "POST", "/v1/watch", { token, body });
    expect(WatchReply.parse(await free.json())).toMatchObject({ type: "watched", watched: { heard: true } });
    expect(gateway.brain.watched).toMatchObject([body]);
    expect((await powerOf(gateway, token)).free_used_today).toBe(0);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    const paid = await call(gateway.base, "POST", "/v1/watch", { token, body });
    expect(WatchReply.parse(await paid.json())).toMatchObject({ type: "watched" });
    expect((await powerOf(gateway, token)).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("takes a whole short video from her computer, far past the usual 64 KB", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.watcher = watchAs(watched);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "watch-2@venom.test", "watch secret word");
    const video = `data:video/mp4;base64,${"A".repeat(12_000_000)}`;

    const reply = await call(gateway.base, "POST", "/v1/watch", { token, body: { job: "Learn the steps", name: "demo.mp4", video } });
    expect(reply.status).toBe(200);
    expect(gateway.brain.watched.at(-1)?.video).toHaveLength(video.length);
    await gateway.stop();
  });

  it("refuses a stranger, a link that is not YouTube and data that is not a video", async () => {
    const gateway = await startGateway(environment);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "watch-3@venom.test", "watch secret word");
    const body = { job: "Learn it", name: "clip", video: "https://youtu.be/abc" };

    expect((await call(gateway.base, "POST", "/v1/watch", { body })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/watch", { token, body: { ...body, video: "https://example.com/clip.mp4" } })).status).toBe(400);
    expect((await call(gateway.base, "POST", "/v1/watch", { token, body: { ...body, video: "data:image/png;base64,AAAA" } })).status).toBe(400);
    expect(gateway.brain.watched).toEqual([]);
    await gateway.stop();
  });
});
