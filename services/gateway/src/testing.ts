import { setTimeout as sleep } from "node:timers/promises";
import { EngineId, NextMove, TurnEvent, type Comprehension, type ComprehendReply, type ComprehendRequest, type Digest, type DigestReply, type DigestRequest, type EmbeddingRequest, type AnswerKind, type DoctorReply, type EngineLevel, type GuardReply, type GuardRequest, type HearRequest, type JudgeReply, type JudgeRequest, type MoveReply, type MoveRequest, type PlanDraft, type ResolveReply, type ResolveRequest, type ScreenOpen, type SpeakRequest, type TaughtHowTo, type TeachReply, type TeachRequest, type TokenUsage, type TurnRequest, type LearnReply, type LearnRequest, type LearnVerdict, type Searched, type SearchReply, type SearchRequest, type Watched, type WatchReply, type WatchRequest } from "@venom/contracts";
import type { BlueprintReply, BlueprintRequest, CraftReply, CraftRequest, SetupReply, SetupRequest } from "@venom/contracts";
import type { z } from "zod";
import { wordVector } from "@venom/memory/testing";
import { BrainError, type Brain, type BrainProblem } from "./brain.ts";

export type BrainStep = z.input<typeof TurnEvent> | { readonly pause: number } | { readonly hold: Promise<void> } | { readonly crash: BrainProblem };

export type BrainScript = (request: TurnRequest) => readonly BrainStep[];

export type MoveScript = (request: MoveRequest, started?: (first: NextMove) => void) => MoveReply | Promise<MoveReply>;

export type TeachScript = (request: TeachRequest) => TeachReply | Promise<TeachReply>;

export type JudgeScript = (request: JudgeRequest) => JudgeReply | Promise<JudgeReply>;

export type GuardScript = (request: GuardRequest) => GuardReply | Promise<GuardReply>;

export type ResolveScript = (request: ResolveRequest) => ResolveReply | Promise<ResolveReply>;
export type ComprehendScript = (request: ComprehendRequest) => ComprehendReply | Promise<ComprehendReply>;
export type DigestScript = (request: DigestRequest) => DigestReply | Promise<DigestReply>;
export type WatchScript = (request: WatchRequest) => WatchReply | Promise<WatchReply>;
export type LearnScript = (request: LearnRequest) => LearnReply | Promise<LearnReply>;
export type SearchScript = (request: SearchRequest) => SearchReply | Promise<SearchReply>;

export interface ScriptedBrain extends Brain {
  readonly requests: TurnRequest[];
  readonly embedded: EmbeddingRequest[];
  readonly moves: MoveRequest[];
  readonly lessons: TeachRequest[];
  readonly judged: JudgeRequest[];
  readonly guarded: GuardRequest[];
  readonly resolved: ResolveRequest[];
  readonly comprehended: ComprehendRequest[];
  readonly prepared: SetupRequest[];
  readonly blueprinted: BlueprintRequest[];
  readonly crafted: CraftRequest[];
  readonly digested: DigestRequest[];
  readonly watched: WatchRequest[];
  readonly taught: LearnRequest[];
  readonly searched: SearchRequest[];
  readonly heard: HearRequest[];
  readonly said: SpeakRequest[];
  hears: string | null;
  script: BrainScript;
  mover: MoveScript;
  teacher: TeachScript;
  hearing: JudgeScript;
  guardian: GuardScript;
  resolver: ResolveScript;
  comprehender: ComprehendScript;
  preparer: (request: SetupRequest) => SetupReply;
  planner: (request: BlueprintRequest) => BlueprintReply;
  crafter: (request: CraftRequest) => CraftReply;
  digester: DigestScript;
  watcher: WatchScript;
  learner: LearnScript;
  searcher: SearchScript;
  doctored: DoctorReply | "unreachable";
  diagnosed: number;
  available: readonly EngineId[];
  embedding: { model: string; working: boolean; usage: TokenUsage };
}

export const scriptedUsage: TokenUsage = { input_tokens: 1200, output_tokens: 60, cost_micro_usd: 2500 };

export function answerWith(reply: (text: string) => string, chunk = 6, usage: TokenUsage = scriptedUsage): BrainScript {
  return (request) => {
    const text = reply(request.text);
    const deltas: BrainStep[] = [];
    for (let start = 0; start < text.length; start += chunk) {
      deltas.push({ type: "delta", text: text.slice(start, start + chunk) });
    }
    return [...deltas, { type: "done", intent: "question", text, document: null, plan: null, model: "scripted-model", usage }];
  };
}

export function planWith(plan: PlanDraft | null, usage: TokenUsage = scriptedUsage): BrainScript {
  return () => [{ type: "done", intent: "task", text: plan === null ? "My plan came back broken. Nothing was done." : plan.title, document: null, plan, model: plan === null ? null : "scripted-model", usage }];
}

export const echoAnswers = answerWith((text) => `You asked: ${text}`);

export const understood: TokenUsage = { input_tokens: 300, output_tokens: 8, cost_micro_usd: 400 };

export const handToLoop: BrainScript = (request) => [{ type: "done", intent: "task", text: request.text, document: null, plan: null, model: null, usage: understood }];

export function handToLoopStarting(start: ScreenOpen): BrainScript {
  return (request) => [{ type: "done", intent: "task", text: request.text, document: null, plan: null, start, model: null, usage: understood }];
}

export function handToLoopReading(page: string): BrainScript {
  return (request) => [{ type: "done", intent: "task", text: request.text, document: null, plan: null, page, model: null, usage: understood }];
}

export function handToLoopDirect(start: ScreenOpen | null = null, whole = false): BrainScript {
  return (request) => [{ type: "done", intent: "task", text: request.text, document: null, plan: null, start, direct: true, whole, model: null, usage: understood }];
}

export function handToLoopAt(level: EngineLevel): BrainScript {
  return (request) => [{ type: "done", intent: "task", text: request.text, document: null, plan: null, level, model: null, usage: understood }];
}

export type ScriptedMove = z.input<typeof NextMove>;

export function choose(next: ScriptedMove, usage: TokenUsage = scriptedUsage): MoveReply {
  return { type: "chosen", next: NextMove.parse(next), model: "scripted-eyes", usage };
}

export function movesWith(choices: readonly ScriptedMove[]): MoveScript {
  let turn = 0;
  return () => {
    const next = choices[Math.min(turn, choices.length - 1)];
    turn += 1;
    if (next === undefined) {
      return { type: "failed", reason: "invalid_output", detail: "No move was scripted.", usage: { input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 } };
    }
    return choose(next);
  };
}

export function hearAs(kind: AnswerKind, engine: EngineId | null = null, usage: TokenUsage = scriptedUsage): JudgeScript {
  return () => ({ type: "judged", kind, engine, model: "scripted-listener", usage });
}

export function guardAs(rule: number | null, usage: TokenUsage = scriptedUsage): GuardScript {
  return () => ({ type: "guarded", rule, model: "scripted-guardian", usage });
}

export function resolveAs(choice: number | null, usage: TokenUsage = scriptedUsage): ResolveScript {
  return () => ({ type: "resolved", choice, model: "scripted-finder", usage });
}

export function comprehendAs(understanding: Comprehension, usage: TokenUsage = scriptedUsage): ComprehendScript {
  return () => ({ type: "comprehended", understanding, model: "scripted-reader", usage });
}

export function digestAs(digest: Digest, usage: TokenUsage = scriptedUsage): DigestScript {
  return () => ({ type: "digested", digest, model: "scripted-reader", usage });
}

export function watchAs(watched: Watched, usage: TokenUsage = scriptedUsage): WatchScript {
  return () => ({ type: "watched", watched, model: "scripted-watcher", usage });
}

export function searchAs(searched: Searched, usage: TokenUsage = scriptedUsage): SearchScript {
  return () => ({ type: "searched", searched, model: "scripted-searcher", usage });
}

export function learnAs(verdict: LearnVerdict, usage: TokenUsage = scriptedUsage): LearnScript {
  return () => ({ type: "learned", verdict, model: "scripted-learner", usage });
}

export function teachWith(draft: TaughtHowTo, usage: TokenUsage = scriptedUsage): TeachScript {
  return () => ({ type: "taught", draft, model: "scripted-teacher", usage });
}

const giveUp = movesWith([{ seen: "Nothing was scripted.", next: { kind: "cannot", reason: "No moves were scripted for this test." } }]);

export function scriptedBrain(script: BrainScript = echoAnswers): ScriptedBrain {
  const brain: ScriptedBrain = {
    requests: [],
    embedded: [],
    moves: [],
    lessons: [],
    judged: [],
    guarded: [],
    resolved: [],
    comprehended: [],
    prepared: [],
    blueprinted: [],
    crafted: [],
    digested: [],
    watched: [],
    taught: [],
    searched: [],
    heard: [],
    said: [],
    hears: "open chrome",
    script,
    mover: giveUp,
    teacher: () => ({ type: "failed", reason: "not_configured", detail: "No how-to was scripted." }),
    hearing: () => ({ type: "failed", reason: "not_configured", detail: "No judgement was scripted." }),
    guardian: guardAs(null),
    resolver: resolveAs(null),
    preparer: () => ({ type: "failed", reason: "not_configured", detail: "No choices were scripted." }),
    planner: () => ({ type: "failed", reason: "not_configured", detail: "No plan was scripted." }),
    crafter: () => ({ type: "failed", reason: "not_configured", detail: "No work was scripted." }),
    comprehender: () => ({ type: "failed", reason: "not_configured", detail: "No understanding was scripted." }),
    digester: () => ({ type: "failed", reason: "not_configured", detail: "No reading was scripted." }),
    watcher: () => ({ type: "failed", reason: "not_configured", detail: "No watching was scripted." }),
    learner: () => ({ type: "failed", reason: "not_configured", detail: "No learning was scripted." }),
    searcher: () => ({ type: "failed", reason: "not_configured", detail: "No search was scripted." }),
    doctored: { blocker: "models", balance: null },
    diagnosed: 0,
    available: EngineId.options,
    embedding: { model: "scripted-embedding", working: true, usage: { input_tokens: 8, output_tokens: 0, cost_micro_usd: 0 } },
    async engines() {
      return brain.available;
    },
    async move(request, signal, started) {
      brain.moves.push(request);
      const left = new Promise<never>((_, refuse) => signal.addEventListener("abort", () => refuse(new BrainError("stopped")), { once: true }));
      return Promise.race([brain.mover(request, started), left]);
    },
    async teach(request) {
      brain.lessons.push(request);
      return brain.teacher(request);
    },
    async judge(request) {
      brain.judged.push(request);
      return brain.hearing(request);
    },
    async guard(request) {
      brain.guarded.push(request);
      return brain.guardian(request);
    },
    async resolve(request) {
      brain.resolved.push(request);
      return brain.resolver(request);
    },
    async setup(request) {
      brain.prepared.push(request);
      return brain.preparer(request);
    },
    async blueprint(request) {
      brain.blueprinted.push(request);
      return brain.planner(request);
    },

    async craft(request) {
      brain.crafted.push(request);
      return brain.crafter(request);
    },

    async comprehend(request) {
      brain.comprehended.push(request);
      return brain.comprehender(request);
    },
    async digest(request) {
      brain.digested.push(request);
      return brain.digester(request);
    },
    async watch(request) {
      brain.watched.push(request);
      return brain.watcher(request);
    },
    async learn(request) {
      brain.taught.push(request);
      return brain.learner(request);
    },
    async search(request) {
      brain.searched.push(request);
      return brain.searcher(request);
    },
    async hear(request) {
      brain.heard.push(request);
      if (brain.hears === null) {
        throw new BrainError("refused", { cause: new Error("the listening model is away") });
      }
      return { text: brain.hears, model: "scripted-ear", usage: scriptedUsage };
    },
    async speak(request) {
      brain.said.push(request);
      return { audio: "SUQz", model: "scripted-mouth", usage: scriptedUsage };
    },
    async doctor() {
      brain.diagnosed += 1;
      if (brain.doctored === "unreachable") {
        throw new BrainError("unreachable", { cause: new Error("the brain is not running") });
      }
      return brain.doctored;
    },
    async embed(request) {
      brain.embedded.push(request);
      if (!brain.embedding.working) {
        throw new BrainError("refused", { cause: new Error("no embedding model is offered") });
      }
      return { model: brain.embedding.model, vectors: request.texts.map(wordVector), usage: brain.embedding.usage };
    },
    async *turn(request, signal) {
      brain.requests.push(request);
      for (const step of brain.script(request)) {
        if ("pause" in step) {
          try {
            await sleep(step.pause, undefined, { signal });
          } catch (error) {
            throw new BrainError("stopped", { cause: error });
          }
        } else if ("hold" in step) {
          await step.hold;
        } else if ("crash" in step) {
          throw new BrainError(step.crash);
        } else {
          yield TurnEvent.parse(step);
        }
      }
    },
  };
  return brain;
}
