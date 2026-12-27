import { AvailableEngines, ComprehendReply, DigestReply, DoctorReply, EmbeddingFailure, Embeddings, GuardReply, HearReply, JudgeReply, LearnReply, MoveLine, ResolveReply, SearchReply, SpeakReply, TeachReply, TurnEvent, WatchReply, type ComprehendRequest, type DigestRequest, type EmbeddingRequest, type EngineId, type GuardRequest, type HearRequest, type JudgeRequest, type LearnRequest, type MoveReply, type MoveRequest, type NextMove, type ResolveRequest, type SearchRequest, type SpeakRequest, type TeachRequest, type TurnRequest, type WatchRequest } from "@venom/contracts";
import { BlueprintReply, CraftReply, SetupReply, type BlueprintRequest, type CraftRequest, type SetupRequest } from "@venom/contracts";
import type { Embedder } from "@venom/memory";
import type { z } from "zod";

const doctorMs = 20_000;
const voiceMs = 30_000;

export interface Brain {
  turn(request: TurnRequest, signal: AbortSignal): AsyncGenerator<TurnEvent>;
  move(request: MoveRequest, signal: AbortSignal, started?: (first: NextMove) => void): Promise<MoveReply>;
  teach(request: TeachRequest, signal: AbortSignal): Promise<TeachReply>;
  judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply>;
  guard(request: GuardRequest, signal: AbortSignal): Promise<GuardReply>;
  resolve(request: ResolveRequest, signal: AbortSignal): Promise<ResolveReply>;
  comprehend(request: ComprehendRequest, signal: AbortSignal): Promise<ComprehendReply>;
  setup(request: SetupRequest, signal: AbortSignal): Promise<SetupReply>;
  blueprint(request: BlueprintRequest, signal: AbortSignal): Promise<BlueprintReply>;
  craft(request: CraftRequest, signal: AbortSignal): Promise<CraftReply>;
  digest(request: DigestRequest, signal: AbortSignal): Promise<DigestReply>;
  watch(request: WatchRequest, signal: AbortSignal): Promise<WatchReply>;
  learn(request: LearnRequest, signal: AbortSignal): Promise<LearnReply>;
  search(request: SearchRequest, signal: AbortSignal): Promise<SearchReply>;
  hear(request: HearRequest, signal: AbortSignal): Promise<HearReply>;
  speak(request: SpeakRequest, signal: AbortSignal): Promise<SpeakReply>;
  doctor(signal: AbortSignal): Promise<DoctorReply>;
  engines(): Promise<readonly EngineId[]>;
  embed(request: EmbeddingRequest): Promise<Embeddings>;
}

export type BrainProblem = "unreachable" | "refused" | "timeout" | "stopped" | "malformed";

const explanations: Record<BrainProblem, string> = {
  unreachable: "VENOM's brain is not reachable right now. Try again in a moment.",
  refused: "VENOM's brain could not take this message. Try again in a moment.",
  timeout: "VENOM's brain took too long to answer. Try again.",
  stopped: "This answer was stopped because VENOM is restarting. Try again.",
  malformed: "VENOM's brain sent an answer that could not be read. Try again.",
};

export class BrainError extends Error {
  override readonly name = "BrainError";
  readonly problem: BrainProblem;

  constructor(problem: BrainProblem, options?: ErrorOptions) {
    super(explanations[problem], options);
    this.problem = problem;
  }
}

export interface BrainClientOptions {
  readonly url: string;
  readonly idleMs?: number;
  readonly totalMs?: number;
  readonly embedMs?: number;
  readonly moveMs?: number;
  readonly teachMs?: number;
  readonly judgeMs?: number;
  readonly guardMs?: number;
  readonly resolveMs?: number;
  readonly comprehendMs?: number;
  readonly workshopMs?: number;
  readonly digestMs?: number;
  readonly watchMs?: number;
  readonly learnMs?: number;
  readonly searchMs?: number;
}

export function createBrainClient({ url, idleMs = 45_000, totalMs = 180_000, embedMs = 20_000, moveMs = 150_000, teachMs = 150_000, judgeMs = 15_000, guardMs = 15_000, resolveMs = 15_000, comprehendMs = 90_000, workshopMs = 1_860_000, digestMs = 60_000, watchMs = 1_260_000, learnMs = 60_000, searchMs = 90_000 }: BrainClientOptions): Brain {
  const endpoint = new URL("/v1/turns", url);
  const movesEndpoint = new URL("/v1/moves", url);
  const teachEndpoint = new URL("/v1/teach", url);
  const judgeEndpoint = new URL("/v1/judge", url);
  const guardEndpoint = new URL("/v1/guard", url);
  const resolveEndpoint = new URL("/v1/resolve", url);
  const comprehendEndpoint = new URL("/v1/comprehend", url);
  const setupEndpoint = new URL("/v1/setup", url);
  const blueprintEndpoint = new URL("/v1/blueprint", url);
  const craftEndpoint = new URL("/v1/craft", url);
  const digestEndpoint = new URL("/v1/digest", url);
  const watchEndpoint = new URL("/v1/watch", url);
  const learnEndpoint = new URL("/v1/learn", url);
  const searchEndpoint = new URL("/v1/search", url);
  const hearEndpoint = new URL("/v1/voice/hear", url);
  const speakEndpoint = new URL("/v1/voice/speak", url);
  const doctorEndpoint = new URL("/v1/doctor", url);
  const enginesEndpoint = new URL("/v1/engines", url);
  const embeddingsEndpoint = new URL("/v1/embeddings", url);

  return {
    async embed(request) {
      let response: Response;
      try {
        response = await fetch(embeddingsEndpoint, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(embedMs),
        });
      } catch (error) {
        throw new BrainError(error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "unreachable", { cause: error });
      }
      const body: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        const failure = EmbeddingFailure.safeParse(body);
        throw new BrainError("refused", { cause: new Error(failure.success ? failure.data.detail : `brain answered ${response.status}`) });
      }
      const parsed = Embeddings.safeParse(body);
      if (!parsed.success || parsed.data.vectors.length !== request.texts.length) {
        throw new BrainError("malformed", { cause: parsed.error ?? new Error("the brain returned the wrong number of vectors") });
      }
      return parsed.data;
    },

    async move(request, signal, started) {
      const overall = AbortSignal.timeout(moveMs);
      try {
        const response = await fetch(movesEndpoint, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/x-ndjson" },
          body: JSON.stringify(request),
          signal: AbortSignal.any([signal, overall]),
        });
        if (!response.ok || response.body === null) {
          await response.body?.cancel();
          throw new BrainError("refused", { cause: new Error(`brain answered ${response.status}`) });
        }
        for await (const line of linesOf(response.body)) {
          const said = read(MoveLine, line);
          if (said.type !== "started") {
            return said;
          }
          started?.(said.next);
        }
        throw new BrainError("malformed", { cause: new Error("the brain stopped in the middle of its answer") });
      } catch (error) {
        throw error instanceof BrainError ? error : new BrainError(signal.aborted ? "stopped" : overall.aborted ? "timeout" : "unreachable", { cause: error });
      }
    },

    async teach(request, signal) {
      return posted(teachEndpoint, request, signal, teachMs, TeachReply);
    },

    async judge(request, signal) {
      return posted(judgeEndpoint, request, signal, judgeMs, JudgeReply);
    },

    async guard(request, signal) {
      return posted(guardEndpoint, request, signal, guardMs, GuardReply);
    },

    async resolve(request, signal) {
      return posted(resolveEndpoint, request, signal, resolveMs, ResolveReply);
    },

    async setup(request, signal) {
      return posted(setupEndpoint, request, signal, workshopMs, SetupReply);
    },

    async blueprint(request, signal) {
      return posted(blueprintEndpoint, request, signal, workshopMs, BlueprintReply);
    },

    async craft(request, signal) {
      return posted(craftEndpoint, request, signal, workshopMs, CraftReply);
    },

    async comprehend(request, signal) {
      return posted(comprehendEndpoint, request, signal, comprehendMs, ComprehendReply);
    },

    async digest(request, signal) {
      return posted(digestEndpoint, request, signal, digestMs, DigestReply);
    },

    async watch(request, signal) {
      return posted(watchEndpoint, request, signal, watchMs, WatchReply);
    },

    async learn(request, signal) {
      return posted(learnEndpoint, request, signal, learnMs, LearnReply);
    },

    async search(request, signal) {
      return posted(searchEndpoint, request, signal, searchMs, SearchReply);
    },

    async hear(request, signal) {
      return posted(hearEndpoint, request, signal, voiceMs, HearReply);
    },

    async speak(request, signal) {
      return posted(speakEndpoint, request, signal, voiceMs, SpeakReply);
    },

    async doctor(signal) {
      try {
        const response = await fetch(doctorEndpoint, { headers: { accept: "application/json" }, signal: AbortSignal.any([signal, AbortSignal.timeout(doctorMs)]) });
        if (!response.ok) {
          throw new BrainError("refused", { cause: new Error(`brain answered ${response.status}`) });
        }
        return DoctorReply.parse(await response.json());
      } catch (error) {
        throw error instanceof BrainError ? error : new BrainError("unreachable", { cause: error });
      }
    },

    async engines() {
      try {
        const response = await fetch(enginesEndpoint, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(3000) });
        if (!response.ok) {
          throw new BrainError("refused", { cause: new Error(`brain answered ${response.status}`) });
        }
        return AvailableEngines.parse(await response.json()).available;
      } catch (error) {
        throw error instanceof BrainError ? error : new BrainError("unreachable", { cause: error });
      }
    },

    async *turn(request, signal) {
      const idle = new AbortController();
      const overall = AbortSignal.timeout(totalMs);
      const combined = AbortSignal.any([signal, overall, idle.signal]);
      let timer = setTimeout(() => idle.abort(), idleMs);
      const stillAlive = () => {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), idleMs);
      };
      const cause = (error: unknown): BrainError => {
        if (error instanceof BrainError) {
          return error;
        }
        if (signal.aborted) {
          return new BrainError("stopped", { cause: error });
        }
        if (overall.aborted || idle.signal.aborted) {
          return new BrainError("timeout", { cause: error });
        }
        return new BrainError("unreachable", { cause: error });
      };

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/x-ndjson" },
          body: JSON.stringify(request),
          signal: combined,
        });
        if (!response.ok || response.body === null) {
          await response.body?.cancel();
          throw new BrainError("refused", { cause: new Error(`brain answered ${response.status}`) });
        }

        for await (const line of linesOf(response.body, stillAlive)) {
          yield parseLine(line);
        }
      } catch (error) {
        throw cause(error);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

async function posted<T>(endpoint: URL, request: unknown, signal: AbortSignal, limitMs: number, shape: z.ZodType<T>): Promise<T> {
  const overall = AbortSignal.timeout(limitMs);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.any([signal, overall]),
    });
  } catch (error) {
    throw new BrainError(signal.aborted ? "stopped" : overall.aborted ? "timeout" : "unreachable", { cause: error });
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new BrainError("refused", { cause: new Error(`brain answered ${response.status}`) });
  }
  const parsed = shape.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) {
    throw new BrainError("malformed", { cause: parsed.error });
  }
  return parsed.data;
}

const embeddedMs = 60_000;
const embeddedKept = 20;

export function brainEmbedder(brain: Brain): Embedder {
  const kept = new Map<string, { readonly at: number; readonly work: ReturnType<Embedder["embed"]> }>();
  return {
    async embed(texts, requestId) {
      const key = JSON.stringify(texts);
      const known = kept.get(key);
      if (known !== undefined && Date.now() - known.at < embeddedMs) {
        return { ...(await known.work), usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } };
      }
      const work = brain.embed({ request_id: requestId, texts: [...texts] });
      kept.delete(key);
      kept.set(key, { at: Date.now(), work });
      for (const oldest of [...kept.keys()].slice(0, Math.max(0, kept.size - embeddedKept))) {
        kept.delete(oldest);
      }
      return work.catch((error: unknown) => {
        kept.delete(key);
        throw error;
      });
    },
  };
}

async function* linesOf(body: ReadableStream<Uint8Array<ArrayBuffer>>, heard: () => void = () => undefined): AsyncGenerator<string> {
  let buffer = "";
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    heard();
    const lines = (buffer + chunk).split("\n");
    buffer = lines.pop() ?? "";
    yield* lines.map((line) => line.trim()).filter((line) => line.length > 0);
  }
  if (buffer.trim().length > 0) {
    yield buffer.trim();
  }
}

function parseLine(line: string): TurnEvent {
  return read(TurnEvent, line);
}

function read<T>(shape: z.ZodType<T>, line: string): T {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    throw new BrainError("malformed", { cause: error });
  }
  const parsed = shape.safeParse(value);
  if (!parsed.success) {
    throw new BrainError("malformed", { cause: parsed.error });
  }
  return parsed.data;
}
