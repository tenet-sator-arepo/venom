import { ApiError, HeardWords, PowerStatus, SpokenAudio, voiceLimits } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { voiceWords } from "../src/routes/voice.ts";
import { answerWith } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, openLive, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;

beforeAll(async () => {
  environment = await createEnvironment();
});

afterAll(async () => {
  await destroyEnvironment(environment);
});

const powerOf = async (gateway: RunningGateway, token: string) => PowerStatus.parse(await (await call(gateway.base, "GET", "/v1/power", { token })).json());

describe("talking to VENOM", () => {
  it("hears and speaks for her device, and spends her power only with a paid engine", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.available = ["dove", "utopia"];
    const email = "voice-1@venom.test";
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, email, "voice secret word");

    const heard = await call(gateway.base, "POST", "/v1/voice/hear", { token, body: { audio: "UklGRg==" } });
    expect(HeardWords.parse(await heard.json())).toEqual({ text: "open chrome" });
    expect((await powerOf(gateway, token)).free_used_today).toBe(0);

    await gateway.power.grant({ email, units: 1000, note: "Test grant" });
    await call(gateway.base, "PUT", "/v1/engines/current", { token, body: { engine: "utopia" } });
    const spoken = await call(gateway.base, "POST", "/v1/voice/speak", { token, body: { text: "Done, buddy." } });
    expect(SpokenAudio.parse(await spoken.json())).toEqual({ audio: "SUQz" });
    expect(gateway.brain.said).toMatchObject([{ text: "Done, buddy." }]);
    expect((await powerOf(gateway, token)).balance).toBeLessThan(1000);
    await gateway.stop();
  });

  it("takes a long sound, refuses a stranger, and says it plainly when it could not hear", async () => {
    const gateway = await startGateway(environment);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "voice-2@venom.test", "voice secret word");
    const long = "A".repeat(voiceLimits.sound);
    expect((await call(gateway.base, "POST", "/v1/voice/hear", { token, body: { audio: long } })).status).toBe(200);
    expect((await call(gateway.base, "POST", "/v1/voice/hear", { body: { audio: "UklGRg==" } })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/voice/speak", { body: { text: "Hello" } })).status).toBe(401);
    expect((await call(gateway.base, "POST", "/v1/voice/speak", { token, body: { text: "  " } })).status).toBe(400);

    gateway.brain.hears = null;
    const deaf = await call(gateway.base, "POST", "/v1/voice/hear", { token, body: { audio: "UklGRg==" } });
    expect(deaf.status).toBe(503);
    expect(ApiError.parse(await deaf.json()).message).toBe(voiceWords.deaf);
    await gateway.stop();
  });

  it("tells the brain when she said it out loud", async () => {
    const gateway = await startGateway(environment);
    gateway.brain.script = answerWith((text) => text);
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "voice-3@venom.test", "voice secret word");
    const live = openLive(gateway.base, token);
    await live.opened;
    for (const body of [{ text: "How are you?", spoken: true }, { text: "And now typed" }]) {
      const { request_id } = (await (await call(gateway.base, "POST", "/v1/messages", { token, body })).json()) as { request_id: string };
      await live.settled(request_id);
    }
    expect(gateway.brain.requests.map(({ spoken }) => spoken)).toEqual([true, false]);
    live.socket.close();
    await gateway.stop();
  });
});
