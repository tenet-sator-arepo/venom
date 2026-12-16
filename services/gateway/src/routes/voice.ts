import { engines, HearAudio, HeardWords, SpeakWords, SpokenAudio, voiceLimits, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { GatewayError } from "../errors.ts";

export const voiceWords = {
  deaf: "I couldn't hear that properly, buddy. Say it again?",
  mute: "I lost my voice for a moment, buddy. I'm still here.",
} as const;

const soundBodyLimit = voiceLimits.sound + 1024;

export function voiceRoutes(app: FastifyInstance, { brain, power, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class === "free") {
        return;
      }
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
    } catch (error) {
      app.log.error({ err: error }, "could not record the power the voice used");
    }
  }

  function unheard(error: unknown, words: string): unknown {
    if (!(error instanceof BrainError)) {
      return error;
    }
    app.log.warn({ err: error.cause, problem: error.problem }, "the voice did not work");
    return new GatewayError(503, "internal", words);
  }

  app.post("/v1/voice/hear", { bodyLimit: soundBodyLimit }, async (request) => {
    const device = requireSignedIn(request);
    const { audio } = HearAudio.parse(request.body);
    const reply = await brain.hear({ request_id: request.id, audio }, stopping).catch((error: unknown) => {
      throw unheard(error, voiceWords.deaf);
    });
    await charge(device, request.id, reply.model, reply.usage);
    return HeardWords.parse({ text: reply.text });
  });

  app.post("/v1/voice/speak", async (request) => {
    const device = requireSignedIn(request);
    const { text } = SpeakWords.parse(request.body);
    const reply = await brain.speak({ request_id: request.id, text }, stopping).catch((error: unknown) => {
      throw unheard(error, voiceWords.mute);
    });
    await charge(device, request.id, reply.model, reply.usage);
    return SpokenAudio.parse({ audio: reply.audio });
  });
}
