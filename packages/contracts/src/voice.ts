import { z } from "zod";
import { TokenUsage } from "./brain.ts";
import { ModelName } from "./power.ts";
import { Id } from "./primitives.ts";
import { contracts } from "./registry.ts";

export const voiceLimits = {
  sound: 2_400_000,
  spoken: 12_000_000,
  words: 1200,
  heard: 4000,
} as const;

const sound = (limit: number) => z.string().min(1).max(limit).regex(/^[A-Za-z0-9+/]+={0,2}$/);

export const HearAudio = z
  .strictObject({ audio: sound(voiceLimits.sound) })
  .register(contracts, { id: "HearAudio" });

export const HeardWords = z
  .strictObject({ text: z.string().max(voiceLimits.heard) })
  .register(contracts, { id: "HeardWords" });

export const SpeakWords = z
  .strictObject({ text: z.string().min(1).max(voiceLimits.words).regex(/\S/) })
  .register(contracts, { id: "SpeakWords" });

export const SpokenAudio = z
  .strictObject({ audio: sound(voiceLimits.spoken) })
  .register(contracts, { id: "SpokenAudio" });

export const HearRequest = z
  .strictObject({ request_id: Id, audio: sound(voiceLimits.sound) })
  .register(contracts, { id: "HearRequest" });

export const HearReply = z
  .strictObject({ text: z.string().max(voiceLimits.heard), model: ModelName, usage: TokenUsage })
  .register(contracts, { id: "HearReply" });

export const SpeakRequest = z
  .strictObject({ request_id: Id, text: z.string().min(1).max(voiceLimits.words).regex(/\S/) })
  .register(contracts, { id: "SpeakRequest" });

export const SpeakReply = z
  .strictObject({ audio: sound(voiceLimits.spoken), model: ModelName, usage: TokenUsage })
  .register(contracts, { id: "SpeakReply" });

export type HearRequest = z.infer<typeof HearRequest>;
export type HearReply = z.infer<typeof HearReply>;
export type SpeakRequest = z.infer<typeof SpeakRequest>;
export type SpeakReply = z.infer<typeof SpeakReply>;
