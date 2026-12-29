import { z } from "zod";
import { AdvisorBrief, advisorLimits } from "./advisors.ts";
import { BlockerKind, MessageText } from "./gateway.ts";
import { FollowHowTo, HowToChoice, howToLimits, HowToPick, TaughtHowTo, TaughtLine } from "./howtos.ts";
import { JobBrief } from "./jobs.ts";
import { MemoryContext } from "./memory.ts";
import { EngineId, EngineLevel, ModelName, scoreLimits } from "./power.ts";
import { Id } from "./primitives.ts";
import { PromptRole } from "./prompts.ts";
import { SkillDraft, SkillSource, skillLimits } from "./skills.ts";
import { PlanDraft } from "./plan.ts";
import { ChatDocument, ChecklistStep, ConnectorService, goalLimits, Speaker } from "./records.ts";
import { contracts } from "./registry.ts";
import { ruleLimits, RuleWords } from "./rules.ts";
import { Approach, NextMove, Observation, PastMove, SavedPlace, ScreenOpen, screenLimits } from "./screen.ts";

export const ConversationEntry = z
  .strictObject({
    speaker: Speaker,
    text: z.string().min(1).max(16_000),
  })
  .register(contracts, { id: "ConversationEntry" });

export const TaskMode = z
  .enum(["plan", "loop"])
  .register(contracts, { id: "TaskMode" });

export const unfinishedLimit = 3;

export const ResumableJob = z
  .strictObject({
    number: z.int().min(1).max(unfinishedLimit),
    title: z.string().min(1).max(goalLimits.title).nullable().default(null),
    goal: MessageText,
  })
  .register(contracts, { id: "ResumableJob" });

export const workingLimits = {
  jobs: 3,
  did: 8,
  minutes: 24 * 60,
} as const;

export const WorkingJob = z
  .strictObject({
    goal: MessageText,
    title: z.string().min(1).max(goalLimits.title).nullable().default(null),
    held: z.boolean(),
    question: z.string().min(1).max(goalLimits.question).nullable().default(null),
    checklist: z.array(ChecklistStep).max(goalLimits.steps).default([]),
    did: z.array(z.string().min(1).max(screenLimits.intent)).max(workingLimits.did).default([]),
    doing: z.string().min(1).max(screenLimits.intent).nullable().default(null),
    moves: z.int().nonnegative(),
    minutes: z.int().nonnegative().max(workingLimits.minutes),
  })
  .register(contracts, { id: "WorkingJob" });

export const TurnRequest = z
  .strictObject({
    request_id: Id,
    account_id: Id,
    device_id: Id,
    engine: EngineId,
    history: z.array(ConversationEntry).max(40),
    memories: z.array(MemoryContext).max(40),
    remembered: MemoryContext.nullable(),
    connectors: z.array(ConnectorService).max(2),
    task_mode: TaskMode,
    howtos: z.array(HowToChoice).max(howToLimits.offered).default([]),
    jobs: z.array(ResumableJob).max(unfinishedLimit).default([]),
    working: z.array(WorkingJob).max(workingLimits.jobs).default([]),
    chat: z.boolean().default(false),
    spoken: z.boolean().default(false),
    text: MessageText,
  })
  .register(contracts, { id: "TurnRequest" });

export const IntentKind = z
  .enum(["question", "task"])
  .register(contracts, { id: "IntentKind" });

export const Intent = z
  .strictObject({
    kind: IntentKind,
    howto: z.int().min(1).max(howToLimits.offered).nullable().default(null),
    step_by_step: z.boolean().default(false),
    changed: z.boolean().default(false),
    resume: z.int().min(1).max(unfinishedLimit).nullable().default(null),
    level: EngineLevel.nullable().default(null),
    start: ScreenOpen.nullable().default(null),
    page: z.string().min(1).max(screenLimits.fileName).nullable().default(null),
    direct: z.boolean().default(false),
    whole: z.boolean().default(false),
  })
  .register(contracts, { id: "Intent" });

export const TextOutput = z
  .strictObject({ kind: z.literal("text") })
  .register(contracts, { id: "TextOutput" });

export const StructuredOutput = z
  .strictObject({ kind: z.literal("structured"), contract: z.enum(["Intent", "PlanDraft", "NextMove", "TaughtHowTo", "AnswerJudgement", "GuardVerdict", "ResolveVerdict", "Comprehension", "Digest", "Watched", "LearnVerdict", "Searched", "Blueprint", "Craft", "Setup"]) })
  .register(contracts, { id: "StructuredOutput" });

export const ReasoningOutput = z
  .discriminatedUnion("kind", [TextOutput, StructuredOutput])
  .register(contracts, { id: "ReasoningOutput" });

export const watchLimits = { job: 4000, name: 260, link: 2048, video: 28_000_000, file: 20_000_000, about: 1200, length: 12, moments: 40, at: 12, seen: 400, said: 600, words: 20, word: 200 } as const;

export const YouTubeLink = z
  .string()
  .max(watchLimits.link)
  .regex(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/\S+$/)
  .register(contracts, { id: "YouTubeLink" });

export const VideoData = z
  .string()
  .max(watchLimits.video)
  .regex(/^data:video\/[a-z0-9.+-]+;base64,/)
  .register(contracts, { id: "VideoData" });

export const WatchVideo = z.union([YouTubeLink, VideoData]).register(contracts, { id: "WatchVideo" });

export const ReasoningRequest = z
  .strictObject({
    request_id: Id,
    role: PromptRole,
    prompt_version: z.int().positive(),
    messages: z.array(ConversationEntry).min(1).max(41),
    memories: z.array(MemoryContext).max(40),
    remembered: MemoryContext.nullable(),
    connectors: z.array(ConnectorService).max(2).nullable(),
    picture: z.string().min(1).max(2_000_000).nullable(),
    pictures: z.array(z.string().min(1).max(2_000_000)).max(8).default([]),
    video: WatchVideo.nullable().default(null),
    web: z.int().min(1).max(10).nullable().default(null),
    output: ReasoningOutput,
    max_output_tokens: z.int().min(1).max(32_000),
  })
  .register(contracts, { id: "ReasoningRequest" });

export const ReasoningFailure = z
  .enum(["not_configured", "refused", "rate_limited", "unavailable", "timeout", "invalid_output", "internal"])
  .register(contracts, { id: "ReasoningFailure" });

export const TokenUsage = z
  .strictObject({
    input_tokens: z.int().nonnegative(),
    output_tokens: z.int().nonnegative(),
    cost_micro_usd: z.int().nonnegative(),
  })
  .register(contracts, { id: "TokenUsage" });

export const EmbeddingText = z
  .string()
  .min(1)
  .max(2000)
  .regex(/\S/)
  .register(contracts, { id: "EmbeddingText" });

export const EmbeddingRequest = z
  .strictObject({
    request_id: Id,
    texts: z.array(EmbeddingText).min(1).max(32),
  })
  .register(contracts, { id: "EmbeddingRequest" });

export const Embeddings = z
  .strictObject({
    model: ModelName,
    vectors: z.array(z.array(z.number()).min(1).max(8192)).min(1).max(32),
    usage: TokenUsage,
  })
  .register(contracts, { id: "Embeddings" });

export const EmbeddingFailure = z
  .strictObject({
    error: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "EmbeddingFailure" });

export const ReasoningDelta = z
  .strictObject({ type: z.literal("delta"), text: z.string().min(1) })
  .register(contracts, { id: "ReasoningDelta" });

export const ReasoningDone = z
  .strictObject({
    type: z.literal("done"),
    text: z.string(),
    model: ModelName,
    stop_reason: z.string().nullable(),
    usage: TokenUsage,
  })
  .register(contracts, { id: "ReasoningDone" });

export const ReasoningFailed = z
  .strictObject({ type: z.literal("failed"), reason: ReasoningFailure, detail: z.string().min(1) })
  .register(contracts, { id: "ReasoningFailed" });

export const ReasoningEvent = z
  .discriminatedUnion("type", [ReasoningDelta, ReasoningDone, ReasoningFailed])
  .register(contracts, { id: "ReasoningEvent" });

export const TurnDelta = z
  .strictObject({ type: z.literal("delta"), text: z.string().min(1) })
  .register(contracts, { id: "TurnDelta" });

export const TurnDone = z
  .strictObject({
    type: z.literal("done"),
    intent: IntentKind,
    text: z.string().min(1).max(16_000),
    document: ChatDocument.nullable(),
    plan: PlanDraft.nullable(),
    howto: HowToPick.nullable().default(null),
    resume: z.int().min(1).max(unfinishedLimit).nullable().default(null),
    level: EngineLevel.nullable().default(null),
    start: ScreenOpen.nullable().default(null),
    page: z.string().min(1).max(screenLimits.fileName).nullable().default(null),
    direct: z.boolean().default(false),
    whole: z.boolean().default(false),
    model: ModelName.nullable(),
    usage: TokenUsage,
  })
  .register(contracts, { id: "TurnDone" });

export const TurnFailed = z
  .strictObject({ type: z.literal("failed"), reason: ReasoningFailure, detail: z.string().min(1) })
  .register(contracts, { id: "TurnFailed" });

export const TurnEvent = z
  .discriminatedUnion("type", [TurnDelta, TurnDone, TurnFailed])
  .register(contracts, { id: "TurnEvent" });

export const EarlierGoal = z
  .strictObject({
    goal: MessageText,
    result: z.string().min(1).max(600),
    title: z.string().min(1).max(goalLimits.title).nullable().default(null),
  })
  .register(contracts, { id: "EarlierGoal" });

export const recentLimits = {
  jobs: 6,
  did: 3,
  result: 240,
} as const;

export const RecentJob = z
  .strictObject({
    goal: MessageText,
    result: z.string().min(1).max(recentLimits.result),
    did: z.array(z.string().min(1).max(screenLimits.intent)).max(recentLimits.did).default([]),
  })
  .register(contracts, { id: "RecentJob" });

export const lessonLimits = {
  lessons: 12,
  failed: 6,
} as const;

export const Lesson = z
  .strictObject({
    goal: MessageText,
    worked: z.boolean(),
    way: z.string().min(1).max(goalLimits.way).nullable().default(null),
    failed: z.array(z.string().min(1).max(goalLimits.way)).max(lessonLimits.failed).default([]),
  })
  .register(contracts, { id: "Lesson" });

export const MoveRequest = z
  .strictObject({
    request_id: Id,
    account_id: Id,
    engine: EngineId,
    order: z.array(ModelName).max(scoreLimits.models).default([]),
    goal: MessageText,
    resumed: MessageText.nullable().default(null),
    holding: MessageText.nullable().default(null),
    back_from: MessageText.nullable().default(null),
    earlier: EarlierGoal.nullable(),
    unfinished: z.array(EarlierGoal).max(unfinishedLimit).default([]),
    recent: z.array(RecentJob).max(recentLimits.jobs).default([]),
    direct: z.boolean().default(false),
    doubted: z.string().min(1).max(screenLimits.answer).nullable().default(null),
    lingering: z.string().min(1).max(goalLimits.stepWords).nullable().default(null),
    unlocking: z.string().min(1).max(screenLimits.question).nullable().default(null),
    wondered: z.string().min(1).max(screenLimits.question).nullable().default(null),
    moves: z.array(PastMove).max(screenLimits.moves),
    guidance: z.array(MessageText).max(screenLimits.guidance),
    memories: z.array(MemoryContext).max(40),
    howto: FollowHowTo.nullable().default(null),
    checklist: z.array(ChecklistStep).max(goalLimits.steps).default([]),
    approach: Approach.nullable().default(null),
    advisors: z.array(AdvisorBrief).max(advisorLimits.advisors).default([]),
    lessons: z.array(Lesson).max(lessonLimits.lessons).default([]),
    rules: z.array(RuleWords).max(ruleLimits.rules).default([]),
    places: z.array(SavedPlace).max(screenLimits.places).default([]),
    skills: z.array(SkillDraft).max(skillLimits.briefs).default([]),
    brief: JobBrief.nullable().default(null),
    observation: Observation,
  })
  .register(contracts, { id: "MoveRequest" });

export const MoveChosen = z
  .strictObject({
    type: z.literal("chosen"),
    next: NextMove,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "MoveChosen" });

export const MoveFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
    usage: TokenUsage,
  })
  .register(contracts, { id: "MoveFailed" });

export const MoveReply = z
  .discriminatedUnion("type", [MoveChosen, MoveFailed])
  .register(contracts, { id: "MoveReply" });

export const MoveStarted = z
  .strictObject({ type: z.literal("started"), next: NextMove })
  .register(contracts, { id: "MoveStarted" });

export const MoveLine = z
  .discriminatedUnion("type", [MoveStarted, MoveChosen, MoveFailed])
  .register(contracts, { id: "MoveLine" });

export const TeachRequest = z
  .strictObject({
    request_id: Id,
    account_id: Id,
    engine: EngineId,
    said: z.array(TaughtLine).min(1).max(howToLimits.lines),
    draft: TaughtHowTo.nullable(),
  })
  .register(contracts, { id: "TeachRequest" });

export const TeachDone = z
  .strictObject({
    type: z.literal("taught"),
    draft: TaughtHowTo,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "TeachDone" });

export const TeachFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "TeachFailed" });

export const TeachReply = z
  .discriminatedUnion("type", [TeachDone, TeachFailed])
  .register(contracts, { id: "TeachReply" });

export const AnswerKind = z.enum(["stop", "carry_on", "engine", "chat", "job", "words"]).register(contracts, { id: "AnswerKind" });

export const AnswerJudgement = z
  .strictObject({ kind: AnswerKind, engine: EngineId.nullable().default(null) })
  .register(contracts, { id: "AnswerJudgement" });

export const JudgeRequest = z
  .strictObject({
    request_id: Id,
    text: MessageText,
    question: z.string().min(1).max(goalLimits.question).nullable(),
    goal: MessageText.nullable().default(null),
  })
  .register(contracts, { id: "JudgeRequest" });

export const JudgeDone = z
  .strictObject({
    type: z.literal("judged"),
    kind: AnswerKind,
    engine: EngineId.nullable().default(null),
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "JudgeDone" });

export const JudgeFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "JudgeFailed" });

export const JudgeReply = z.discriminatedUnion("type", [JudgeDone, JudgeFailed]).register(contracts, { id: "JudgeReply" });

export const guardLimits = { move: 7000, done: 12 } as const;

export const GuardVerdict = z
  .strictObject({ rule: z.int().min(1).max(ruleLimits.rules).nullable() })
  .register(contracts, { id: "GuardVerdict" });

export const GuardRequest = z
  .strictObject({
    request_id: Id,
    goal: MessageText,
    rules: z.array(RuleWords).min(1).max(ruleLimits.rules),
    move: z.string().min(1).max(guardLimits.move),
    window: z.string().max(screenLimits.windowTitle),
    done: z.array(z.string().min(1).max(screenLimits.intent)).max(guardLimits.done).default([]),
  })
  .register(contracts, { id: "GuardRequest" });

export const GuardDone = z
  .strictObject({
    type: z.literal("guarded"),
    rule: z.int().min(1).max(ruleLimits.rules).nullable(),
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "GuardDone" });

export const GuardFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "GuardFailed" });

export const GuardReply = z.discriminatedUnion("type", [GuardDone, GuardFailed]).register(contracts, { id: "GuardReply" });

export const resolveLimits = { folders: 300, name: 260, asked: 400 } as const;

export const ResolveVerdict = z
  .strictObject({ choice: z.int().min(1).max(resolveLimits.folders).nullable() })
  .register(contracts, { id: "ResolveVerdict" });

export const ResolveRequest = z
  .strictObject({
    request_id: Id,
    asked: z.string().min(1).max(resolveLimits.asked),
    folders: z.array(z.string().min(1).max(resolveLimits.name)).min(1).max(resolveLimits.folders),
  })
  .register(contracts, { id: "ResolveRequest" });

export const ResolveDone = z
  .strictObject({
    type: z.literal("resolved"),
    choice: z.int().min(1).max(resolveLimits.folders).nullable(),
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "ResolveDone" });

export const ResolveFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "ResolveFailed" });

export const ResolveReply = z.discriminatedUnion("type", [ResolveDone, ResolveFailed]).register(contracts, { id: "ResolveReply" });

export const comprehendLimits = { job: 4000, files: 8, name: 260, text: 15_000, picture: 700_000, pictures: 8, opened: 2, part: 40, parts: 120, notes: 20, note: 600, talk: 20, said: 2000, steps: 8, step: 300, about: 600, points: 12, point: 300, sections: 12, section: 120, open: 4, question: 300, choices: 4, choice: 80, missing: 3, reply: 2400 } as const;

export const ComprehendFile = z
  .strictObject({
    name: z.string().min(1).max(comprehendLimits.name),
    kind: z.enum(["image", "video", "doc", "other"]),
    parts: z.string().max(comprehendLimits.parts),
    text: z.string().max(comprehendLimits.text),
    pictures: z.array(z.string().min(1).max(comprehendLimits.picture)).max(comprehendLimits.pictures).default([]),
  })
  .register(contracts, { id: "ComprehendFile" });

export const PartLook = z
  .strictObject({
    name: z.string().min(1).max(comprehendLimits.name),
    part: z.int().min(1).max(comprehendLimits.part),
  })
  .register(contracts, { id: "PartLook" });

export const OpenedPart = z
  .strictObject({
    name: z.string().min(1).max(comprehendLimits.name),
    part: z.int().min(1).max(comprehendLimits.part),
    text: z.string().min(1).max(comprehendLimits.text),
  })
  .register(contracts, { id: "OpenedPart" });

export const ComprehendLine = z
  .strictObject({
    speaker: Speaker,
    text: z.string().min(1).max(comprehendLimits.said),
  })
  .register(contracts, { id: "ComprehendLine" });

export const ComprehendRequest = z
  .strictObject({
    request_id: Id,
    job: z.string().min(1).max(comprehendLimits.job),
    files: z.array(ComprehendFile).max(comprehendLimits.files),
    notes: z.array(z.string().min(1).max(comprehendLimits.note)).max(comprehendLimits.notes),
    talk: z.array(ComprehendLine).max(comprehendLimits.talk),
    opened: z.array(OpenedPart).max(comprehendLimits.opened).default([]),
  })
  .register(contracts, { id: "ComprehendRequest" });

export const FileGist = z
  .strictObject({
    name: z.string().min(1).max(comprehendLimits.name),
    about: z.string().min(1).max(comprehendLimits.about),
    points: z.array(z.string().min(1).max(comprehendLimits.point)).max(comprehendLimits.points),
    sections: z.array(z.string().min(1).max(comprehendLimits.section)).max(comprehendLimits.sections),
  })
  .register(contracts, { id: "FileGist" });

export const OpenQuestion = z
  .strictObject({
    question: z.string().min(1).max(comprehendLimits.question),
    choices: z.array(z.string().min(1).max(comprehendLimits.choice)).max(comprehendLimits.choices),
  })
  .register(contracts, { id: "OpenQuestion" });

export const StepSource = z
  .strictObject({
    step: z.int().min(1).max(comprehendLimits.steps),
    name: z.string().min(1).max(comprehendLimits.name),
    at: z.string().max(watchLimits.at),
  })
  .register(contracts, { id: "StepSource" });

export const Sureness = z
  .strictObject({
    job: z.int().min(0).max(100),
    sources: z.int().min(0).max(100),
    steps: z.int().min(0).max(100),
  })
  .register(contracts, { id: "Sureness" });

export const Comprehension = z
  .strictObject({
    goal: z.string().min(1).max(comprehendLimits.about),
    steps: z.array(z.string().min(1).max(comprehendLimits.step)).min(1).max(comprehendLimits.steps),
    deliverable: z.string().min(1).max(comprehendLimits.step),
    sure: z.int().min(0).max(100),
    files: z.array(FileGist).max(comprehendLimits.files),
    open: z.array(OpenQuestion).max(comprehendLimits.open),
    reply: z.string().min(1).max(comprehendLimits.reply).nullable(),
    look: z.array(PartLook).max(comprehendLimits.opened).default([]),
    sources: z.array(StepSource).max(comprehendLimits.steps * 3).default([]),
    missing: z.array(z.string().min(1).max(comprehendLimits.question)).max(comprehendLimits.missing).default([]),
    sureness: Sureness.nullable().default(null),
  })
  .register(contracts, { id: "Comprehension" });

export const ComprehendDone = z
  .strictObject({
    type: z.literal("comprehended"),
    understanding: Comprehension,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "ComprehendDone" });

export const ComprehendFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "ComprehendFailed" });

export const ComprehendReply = z.discriminatedUnion("type", [ComprehendDone, ComprehendFailed]).register(contracts, { id: "ComprehendReply" });

export const digestLimits = { name: 260, part: 14_000, parts: 40, gist: 1500, sections: 12, section: 120 } as const;

export const DigestRequest = z
  .strictObject({
    request_id: Id,
    name: z.string().min(1).max(digestLimits.name),
    part: z.int().min(1).max(digestLimits.parts),
    of: z.int().min(1).max(digestLimits.parts),
    text: z.string().min(1).max(digestLimits.part),
  })
  .register(contracts, { id: "DigestRequest" });

export const Digest = z
  .strictObject({
    gist: z.string().min(1).max(digestLimits.gist),
    sections: z.array(z.string().min(1).max(digestLimits.section)).max(digestLimits.sections),
  })
  .register(contracts, { id: "Digest" });

export const DigestDone = z
  .strictObject({
    type: z.literal("digested"),
    digest: Digest,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "DigestDone" });

export const DigestFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "DigestFailed" });

export const DigestReply = z.discriminatedUnion("type", [DigestDone, DigestFailed]).register(contracts, { id: "DigestReply" });

export const WatchRequest = z
  .strictObject({
    request_id: Id,
    job: z.string().min(1).max(watchLimits.job),
    name: z.string().min(1).max(watchLimits.name),
    video: WatchVideo,
  })
  .register(contracts, { id: "WatchRequest" });

export const WatchMoment = z
  .strictObject({
    at: z.string().min(1).max(watchLimits.at),
    seen: z.string().min(1).max(watchLimits.seen),
    said: z.string().max(watchLimits.said),
  })
  .register(contracts, { id: "WatchMoment" });

export const Watched = z
  .strictObject({
    about: z.string().min(1).max(watchLimits.about),
    length: z.string().max(watchLimits.length),
    moments: z.array(WatchMoment).min(1).max(watchLimits.moments),
    words: z.array(z.string().min(1).max(watchLimits.word)).max(watchLimits.words),
    heard: z.boolean(),
  })
  .register(contracts, { id: "Watched" });

export const WatchDone = z
  .strictObject({
    type: z.literal("watched"),
    watched: Watched,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "WatchDone" });

export const WatchFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "WatchFailed" });

export const WatchReply = z.discriminatedUnion("type", [WatchDone, WatchFailed]).register(contracts, { id: "WatchReply" });

export const LearnRequest = z
  .strictObject({
    request_id: Id,
    taught: z.string().min(1).max(skillLimits.taught),
    source: SkillSource,
    known: z.array(SkillDraft).max(skillLimits.known),
  })
  .register(contracts, { id: "LearnRequest" });

export const LearnVerdict = z
  .strictObject({
    action: z.enum(["new", "add", "none"]),
    to: z.int().min(1).max(skillLimits.known).nullable(),
    skill: SkillDraft.nullable(),
  })
  .register(contracts, { id: "LearnVerdict" });

export const LearnDone = z
  .strictObject({
    type: z.literal("learned"),
    verdict: LearnVerdict,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "LearnDone" });

export const LearnFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "LearnFailed" });

export const LearnReply = z.discriminatedUnion("type", [LearnDone, LearnFailed]).register(contracts, { id: "LearnReply" });

export const searchLimits = { job: 4000, query: 400, found: 5, title: 200, url: 2048, why: 300 } as const;

export const WebAddress = z
  .string()
  .max(searchLimits.url)
  .regex(/^https?:\/\/\S+$/)
  .register(contracts, { id: "WebAddress" });

export const SearchRequest = z
  .strictObject({
    request_id: Id,
    job: z.string().min(1).max(searchLimits.job),
    query: z.string().min(1).max(searchLimits.query),
  })
  .register(contracts, { id: "SearchRequest" });

export const WebFound = z
  .strictObject({
    title: z.string().min(1).max(searchLimits.title),
    url: WebAddress,
    why: z.string().max(searchLimits.why),
  })
  .register(contracts, { id: "WebFound" });

export const Searched = z
  .strictObject({
    found: z.array(WebFound).max(searchLimits.found),
  })
  .register(contracts, { id: "Searched" });

export const SearchDone = z
  .strictObject({
    type: z.literal("searched"),
    searched: Searched,
    model: ModelName,
    usage: TokenUsage,
  })
  .register(contracts, { id: "SearchDone" });

export const SearchFailed = z
  .strictObject({
    type: z.literal("failed"),
    reason: ReasoningFailure,
    detail: z.string().min(1),
  })
  .register(contracts, { id: "SearchFailed" });

export const SearchReply = z.discriminatedUnion("type", [SearchDone, SearchFailed]).register(contracts, { id: "SearchReply" });

export const DoctorReply = z
  .strictObject({
    blocker: BlockerKind.exclude(["brain"]).nullable(),
    balance: z.number().nonnegative().nullable().default(null),
  })
  .register(contracts, { id: "DoctorReply" });

export type ConversationEntry = z.infer<typeof ConversationEntry>;
export type TaskMode = z.infer<typeof TaskMode>;
export type TurnRequest = z.infer<typeof TurnRequest>;
export type IntentKind = z.infer<typeof IntentKind>;
export type Intent = z.infer<typeof Intent>;
export type ResumableJob = z.infer<typeof ResumableJob>;
export type WorkingJob = z.infer<typeof WorkingJob>;
export type TextOutput = z.infer<typeof TextOutput>;
export type StructuredOutput = z.infer<typeof StructuredOutput>;
export type ReasoningOutput = z.infer<typeof ReasoningOutput>;
export type ReasoningRequest = z.infer<typeof ReasoningRequest>;
export type WatchVideo = z.infer<typeof WatchVideo>;
export type WatchRequest = z.infer<typeof WatchRequest>;
export type WatchMoment = z.infer<typeof WatchMoment>;
export type Watched = z.infer<typeof Watched>;
export type WatchReply = z.infer<typeof WatchReply>;
export type LearnRequest = z.infer<typeof LearnRequest>;
export type LearnVerdict = z.infer<typeof LearnVerdict>;
export type LearnReply = z.infer<typeof LearnReply>;
export type StepSource = z.infer<typeof StepSource>;
export type Sureness = z.infer<typeof Sureness>;
export type SearchRequest = z.infer<typeof SearchRequest>;
export type WebFound = z.infer<typeof WebFound>;
export type Searched = z.infer<typeof Searched>;
export type SearchReply = z.infer<typeof SearchReply>;
export type ReasoningFailure = z.infer<typeof ReasoningFailure>;
export type TokenUsage = z.infer<typeof TokenUsage>;
export type EmbeddingText = z.infer<typeof EmbeddingText>;
export type EmbeddingRequest = z.infer<typeof EmbeddingRequest>;
export type Embeddings = z.infer<typeof Embeddings>;
export type EmbeddingFailure = z.infer<typeof EmbeddingFailure>;
export type ReasoningDelta = z.infer<typeof ReasoningDelta>;
export type ReasoningDone = z.infer<typeof ReasoningDone>;
export type ReasoningFailed = z.infer<typeof ReasoningFailed>;
export type ReasoningEvent = z.infer<typeof ReasoningEvent>;
export type TurnDelta = z.infer<typeof TurnDelta>;
export type TurnDone = z.infer<typeof TurnDone>;
export type TurnFailed = z.infer<typeof TurnFailed>;
export type TurnEvent = z.infer<typeof TurnEvent>;
export type EarlierGoal = z.infer<typeof EarlierGoal>;
export type RecentJob = z.infer<typeof RecentJob>;
export type Lesson = z.infer<typeof Lesson>;
export type MoveRequest = z.infer<typeof MoveRequest>;
export type MoveChosen = z.infer<typeof MoveChosen>;
export type MoveFailed = z.infer<typeof MoveFailed>;
export type MoveReply = z.infer<typeof MoveReply>;
export type MoveStarted = z.infer<typeof MoveStarted>;
export type MoveLine = z.infer<typeof MoveLine>;
export type TeachRequest = z.infer<typeof TeachRequest>;
export type TeachDone = z.infer<typeof TeachDone>;
export type TeachFailed = z.infer<typeof TeachFailed>;
export type TeachReply = z.infer<typeof TeachReply>;
export type AnswerKind = z.infer<typeof AnswerKind>;
export type AnswerJudgement = z.infer<typeof AnswerJudgement>;
export type JudgeRequest = z.infer<typeof JudgeRequest>;
export type JudgeDone = z.infer<typeof JudgeDone>;
export type JudgeFailed = z.infer<typeof JudgeFailed>;
export type JudgeReply = z.infer<typeof JudgeReply>;
export type GuardVerdict = z.infer<typeof GuardVerdict>;
export type GuardRequest = z.infer<typeof GuardRequest>;
export type GuardDone = z.infer<typeof GuardDone>;
export type GuardFailed = z.infer<typeof GuardFailed>;
export type GuardReply = z.infer<typeof GuardReply>;
export type ResolveVerdict = z.infer<typeof ResolveVerdict>;
export type ResolveRequest = z.infer<typeof ResolveRequest>;
export type ResolveDone = z.infer<typeof ResolveDone>;
export type ResolveFailed = z.infer<typeof ResolveFailed>;
export type ResolveReply = z.infer<typeof ResolveReply>;
export type ComprehendFile = z.infer<typeof ComprehendFile>;
export type ComprehendLine = z.infer<typeof ComprehendLine>;
export type ComprehendRequest = z.infer<typeof ComprehendRequest>;
export type FileGist = z.infer<typeof FileGist>;
export type OpenQuestion = z.infer<typeof OpenQuestion>;
export type Comprehension = z.infer<typeof Comprehension>;
export type ComprehendDone = z.infer<typeof ComprehendDone>;
export type ComprehendFailed = z.infer<typeof ComprehendFailed>;
export type ComprehendReply = z.infer<typeof ComprehendReply>;
export type PartLook = z.infer<typeof PartLook>;
export type OpenedPart = z.infer<typeof OpenedPart>;
export type DigestRequest = z.infer<typeof DigestRequest>;
export type Digest = z.infer<typeof Digest>;
export type DigestDone = z.infer<typeof DigestDone>;
export type DigestFailed = z.infer<typeof DigestFailed>;
export type DigestReply = z.infer<typeof DigestReply>;
export type DoctorReply = z.infer<typeof DoctorReply>;
