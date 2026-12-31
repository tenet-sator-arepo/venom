import { z } from "zod";
import { ReasoningFailed, TokenUsage } from "./brain.ts";
import { Id } from "./primitives.ts";
import { contracts } from "./registry.ts";

export const buildLimits = { job: 4000, notes: 6000, sources: 30, source: 15_000, name: 260, facts: 60, says: 300, parts: 16, pieces: 10, title: 100, result: 300, task: 1200, proof: 600, needs: 12, steps: 10, remains: 12, stack: 1200, run: 600, tree: 12_000, done: 160, doneLine: 300, history: 24, results: 12_000, actions: 12, content: 60_000, command: 6000, seconds: 900, feedback: 6000, found: 1200, fixes: 8, fix: 400, summary: 600, ideas: 6, at: 400, goal: 3000, pictures: 8, picture: 700_000, todo: 12, todoWords: 160, keep: 2000, listen: 20, adding: 2000, underway: 30_000, drop: 40, computer: 8000, have: 12, ways: 4, gets: 8 } as const;

const said = (limit: number) => z.string().min(1).max(limit);
const inside = z.string().min(1).max(buildLimits.name);

export const KeyName = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]{2,59}$/)
  .register(contracts, { id: "KeyName" });

export const BuildFact = z.strictObject({ says: said(buildLimits.says), source: said(buildLimits.name), quote: said(buildLimits.says) }).register(contracts, { id: "BuildFact" });

export const BuildPiece = z
  .strictObject({ name: said(buildLimits.title), task: said(buildLimits.task), proof: said(buildLimits.proof), needs: z.array(KeyName).max(buildLimits.needs) })
  .register(contracts, { id: "BuildPiece" });

export const BuildPart = z
  .strictObject({ name: said(buildLimits.title), result: said(buildLimits.result), pieces: z.array(BuildPiece).min(1).max(buildLimits.pieces) })
  .register(contracts, { id: "BuildPart" });

export const NeedStep = z.strictObject({ say: said(buildLimits.says), personal: z.boolean() }).register(contracts, { id: "NeedStep" });

export const BuildNeed = z
  .strictObject({
    key: KeyName,
    name: said(buildLimits.title),
    why: said(buildLimits.result),
    page: z.string().max(2048).regex(/^https:\/\/\S+$/),
    steps: z.array(NeedStep).min(1).max(buildLimits.steps),
  })
  .register(contracts, { id: "BuildNeed" });

export const BuildRemark = z.strictObject({ what: said(buildLimits.result), why: said(buildLimits.result) }).register(contracts, { id: "BuildRemark" });

export const BuildIdea = z.strictObject({ what: said(buildLimits.result), why: said(buildLimits.result) }).register(contracts, { id: "BuildIdea" });

export const Blueprint = z
  .strictObject({
    kind: z.enum(["build", "errand"]),
    name: said(buildLimits.title),
    stack: said(buildLimits.stack),
    run: said(buildLimits.run),
    facts: z.array(BuildFact).max(buildLimits.facts),
    parts: z.array(BuildPart).max(buildLimits.parts),
    needs: z.array(BuildNeed).max(buildLimits.needs),
    remains: z.array(BuildRemark).max(buildLimits.remains),
    ideas: z.array(BuildIdea).max(buildLimits.ideas).default([]),
    drop: z.array(z.string().max(12)).max(buildLimits.drop).default([]),
  })
  .register(contracts, { id: "Blueprint" });

export const BuildSource = z.strictObject({ name: said(buildLimits.name), text: said(buildLimits.source) }).register(contracts, { id: "BuildSource" });

export const BuildAdding = z.strictObject({ words: said(buildLimits.adding), plan: said(buildLimits.underway) }).register(contracts, { id: "BuildAdding" });

export const SetupWay = z.strictObject({ name: said(buildLimits.title), why: said(buildLimits.result), program: z.string().max(buildLimits.name).nullable().default(null), missing: z.string().max(buildLimits.title).nullable().default(null) }).register(contracts, { id: "SetupWay" });

export const SetupGet = z.strictObject({ name: said(buildLimits.title), why: said(buildLimits.result), place: z.enum(["project", "computer"]) }).register(contracts, { id: "SetupGet" });

export const Setup = z
  .strictObject({ have: z.array(said(buildLimits.title)).max(buildLimits.have).default([]), ways: z.array(SetupWay).max(buildLimits.ways), gets: z.array(SetupGet).max(buildLimits.gets).default([]) })
  .register(contracts, { id: "Setup" });

export const SetupRequest = z.strictObject({ request_id: Id, job: said(buildLimits.job), notes: z.string().max(buildLimits.notes), computer: z.string().max(buildLimits.computer) }).register(contracts, { id: "SetupRequest" });

export const SetupDone = z.strictObject({ type: z.literal("ready"), setup: Setup, model: z.string().min(1), usage: TokenUsage }).register(contracts, { id: "SetupDone" });

export const SetupReply = z.discriminatedUnion("type", [SetupDone, ReasoningFailed]).register(contracts, { id: "SetupReply" });

export const BlueprintRequest = z
  .strictObject({ request_id: Id, job: said(buildLimits.job), notes: z.string().max(buildLimits.notes), sources: z.array(BuildSource).max(buildLimits.sources), adding: BuildAdding.nullable().default(null), computer: z.string().max(buildLimits.computer).default("") })
  .register(contracts, { id: "BlueprintRequest" });

export const BlueprintDone = z.strictObject({ type: z.literal("planned"), blueprint: Blueprint, model: z.string().min(1), usage: TokenUsage }).register(contracts, { id: "BlueprintDone" });

export const BlueprintReply = z.discriminatedUnion("type", [BlueprintDone, ReasoningFailed]).register(contracts, { id: "BlueprintReply" });

export const WriteAction = z.strictObject({ kind: z.literal("write"), path: inside, content: z.string().max(buildLimits.content) }).register(contracts, { id: "WriteAction" });
export const EditAction = z.strictObject({ kind: z.literal("edit"), path: inside, find: said(buildLimits.content), replace: z.string().max(buildLimits.content) }).register(contracts, { id: "EditAction" });
export const ReadAction = z.strictObject({ kind: z.literal("read"), path: inside, line: z.int().min(1).max(1_000_000) }).register(contracts, { id: "ReadAction" });
export const RunAction = z.strictObject({ kind: z.literal("run"), command: said(buildLimits.command), seconds: z.int().min(1).max(buildLimits.seconds) }).register(contracts, { id: "RunAction" });
export const NeedAction = z.strictObject({ kind: z.literal("need"), need: BuildNeed }).register(contracts, { id: "NeedAction" });

export const LookAction = z.strictObject({ kind: z.literal("look"), at: said(buildLimits.at) }).register(contracts, { id: "LookAction" });
export const HandsAction = z.strictObject({ kind: z.literal("hands"), goal: said(buildLimits.goal) }).register(contracts, { id: "HandsAction" });

export const ListenAction = z.strictObject({ kind: z.literal("listen"), goal: said(buildLimits.goal), seconds: z.int().min(3).max(buildLimits.listen) }).register(contracts, { id: "ListenAction" });
export const TodoItem = z.strictObject({ what: said(buildLimits.todoWords), done: z.boolean() }).register(contracts, { id: "TodoItem" });

export const ShowAction = z.strictObject({ kind: z.literal("show"), at: said(buildLimits.at), program: z.string().max(buildLimits.name).nullable().default(null) }).register(contracts, { id: "ShowAction" });
export const GetAction = z
  .strictObject({ kind: z.literal("get"), name: said(buildLimits.title), why: said(buildLimits.result), command: said(buildLimits.command), seconds: z.int().min(1).max(buildLimits.seconds) })
  .register(contracts, { id: "GetAction" });

export const CraftAction = z.discriminatedUnion("kind", [WriteAction, EditAction, ReadAction, RunAction, NeedAction, LookAction, HandsAction, ListenAction, ShowAction, GetAction]).register(contracts, { id: "CraftAction" });

export const CraftVerdict = z.strictObject({ passed: z.boolean(), unsure: z.boolean().nullish(), found: said(buildLimits.found), fixes: z.array(said(buildLimits.fix)).max(buildLimits.fixes) }).register(contracts, { id: "CraftVerdict" });

export const Craft = z
  .strictObject({
    say: said(buildLimits.says),
    actions: z.array(CraftAction).max(buildLimits.actions).default([]),
    todo: z.array(TodoItem).max(buildLimits.todo).nullish(),
    keep: z.string().max(buildLimits.keep).nullish(),
    done: said(buildLimits.summary).nullable().default(null),
    verdict: CraftVerdict.nullable().default(null),
  })
  .register(contracts, { id: "Craft" });

export const CraftStep = z.strictObject({ say: said(buildLimits.says), results: said(buildLimits.results) }).register(contracts, { id: "CraftStep" });

export const CraftKey = z.strictObject({ key: KeyName, name: said(buildLimits.title), ready: z.boolean() }).register(contracts, { id: "CraftKey" });

export const CraftRequest = z
  .strictObject({
    request_id: Id,
    role: z.enum(["builder", "checker"]),
    job: said(buildLimits.job),
    stack: said(buildLimits.stack),
    run: said(buildLimits.run),
    facts: z.array(said(buildLimits.says)).max(buildLimits.facts),
    part: said(buildLimits.title),
    piece: BuildPiece,
    finished: z.array(said(buildLimits.doneLine)).max(buildLimits.done),
    tree: z.string().max(buildLimits.tree),
    keys: z.array(CraftKey).max(buildLimits.needs * 2),
    feedback: z.string().max(buildLimits.feedback).nullable(),
    notes: z.string().max(buildLimits.notes).default(""),
    todo: z.array(TodoItem).max(buildLimits.todo).default([]),
    keep: z.string().max(buildLimits.keep).default(""),
    history: z.array(CraftStep).max(buildLimits.history),
    computer: z.string().max(buildLimits.computer).default(""),
    pictures: z.array(z.string().min(1).max(buildLimits.picture).regex(/^[A-Za-z0-9+/]+={0,2}$/)).max(buildLimits.pictures).default([]),
  })
  .register(contracts, { id: "CraftRequest" });

export const RefusedAction = z.strictObject({ action: z.int().min(0).max(buildLimits.actions), because: said(buildLimits.fix) }).register(contracts, { id: "RefusedAction" });

export const CraftDone = z
  .strictObject({ type: z.literal("crafted"), craft: Craft, refused: z.array(RefusedAction).max(buildLimits.actions).default([]), model: z.string().min(1), usage: TokenUsage })
  .register(contracts, { id: "CraftDone" });

export const CraftReply = z.discriminatedUnion("type", [CraftDone, ReasoningFailed]).register(contracts, { id: "CraftReply" });

export type BuildFact = z.infer<typeof BuildFact>;
export type BuildIdea = z.infer<typeof BuildIdea>;
export type BuildAdding = z.infer<typeof BuildAdding>;
export type BuildPiece = z.infer<typeof BuildPiece>;
export type BuildPart = z.infer<typeof BuildPart>;
export type BuildNeed = z.infer<typeof BuildNeed>;
export type BuildRemark = z.infer<typeof BuildRemark>;
export type BuildSource = z.infer<typeof BuildSource>;
export type Blueprint = z.infer<typeof Blueprint>;
export type Setup = z.infer<typeof Setup>;
export type SetupWay = z.infer<typeof SetupWay>;
export type SetupGet = z.infer<typeof SetupGet>;
export type SetupRequest = z.infer<typeof SetupRequest>;
export type SetupReply = z.infer<typeof SetupReply>;
export type BlueprintRequest = z.infer<typeof BlueprintRequest>;
export type BlueprintReply = z.infer<typeof BlueprintReply>;
export type CraftAction = z.infer<typeof CraftAction>;
export type CraftVerdict = z.infer<typeof CraftVerdict>;
export type Craft = z.infer<typeof Craft>;
export type TodoItem = z.infer<typeof TodoItem>;
export type RefusedAction = z.infer<typeof RefusedAction>;
export type CraftStep = z.infer<typeof CraftStep>;
export type CraftRequest = z.infer<typeof CraftRequest>;
export type CraftReply = z.infer<typeof CraftReply>;
