import { BlockerCheck, BlueprintReply, BlueprintRequest, CraftReply, CraftRequest, engines, guardLimits, SetupReply, SetupRequest, type CraftAction, type ReasoningFailed, type RefusedAction, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import { judgeMove } from "@venom/safety";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { answerPatiently } from "../patient.ts";

const PlanBody = BlueprintRequest.omit({ request_id: true });
const SetupBody = SetupRequest.omit({ request_id: true });
const CraftBody = CraftRequest.omit({ request_id: true });
const bodyLimit = 10 * 1024 * 1024;
const uncheckedWords = "VENOM could not check this command against her own rules, so it did not run. Try it again.";

function ruinous(action: CraftAction): string | null {
  if (action.kind !== "run" && action.kind !== "get") {
    return null;
  }
  const judged = judgeMove({ effects: [], move: { name: "run", command: action.command } }, { marks: [], focused: null }, "standard", null);
  return judged.verdict === "refuse" ? (judged.because[0] ?? "VENOM never runs that command.") : null;
}

export function buildRoutes(app: FastifyInstance, { brain, power, store, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class !== "free") {
        broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
      }
    } catch (error) {
      app.log.error({ err: error }, "could not record the power the workshop used");
    }
  }

  async function thought<T>(work: Promise<T>): Promise<T | ReasoningFailed> {
    try {
      return await work;
    } catch (error) {
      app.log.warn({ err: error instanceof BrainError ? error.cause : error }, "the workshop could not think");
      return { type: "failed", reason: "internal", detail: "VENOM's workshop could not think right now." };
    }
  }

  async function against(rules: readonly string[], job: string, action: CraftAction, signal: AbortSignal): Promise<string | null> {
    if ((action.kind !== "run" && action.kind !== "get") || rules.length === 0) {
      return null;
    }
    const reply = await brain.guard({ request_id: uuidv7(), goal: job, rules: [...rules], move: `${action.kind === "get" ? `Install ${action.name}` : "Run a command"}: ${action.command}`.slice(0, guardLimits.move), window: "", done: [] }, signal).catch(() => null);
    if (reply?.type !== "guarded") {
      return uncheckedWords;
    }
    const rule = reply.rule === null ? undefined : rules[reply.rule - 1];
    return rule === undefined ? null : `Her own rule says: ${rule}`.slice(0, 400);
  }

  app.get("/v1/builds/doctor", async (request) => {
    requireSignedIn(request);
    const { blocker: kind, balance } = await brain.doctor(stopping).catch(() => ({ blocker: "brain" as const, balance: null }));
    return BlockerCheck.parse({ blocker: kind === null || kind === "models" ? null : { kind, balance } });
  });

  app.post("/v1/builds/setup", { bodyLimit }, async (request, reply) => {
    const device = requireSignedIn(request);
    const asked = SetupBody.parse(request.body);
    return answerPatiently(reply, async (left) => {
      const prepared = await thought(brain.setup({ request_id: request.id, ...asked }, AbortSignal.any([stopping, left])));
      if (prepared.type === "ready") {
        await charge(device, request.id, prepared.model, prepared.usage);
      }
      return SetupReply.parse(prepared);
    });
  });

  app.post("/v1/builds/plan", { bodyLimit }, async (request, reply) => {
    const device = requireSignedIn(request);
    const asked = PlanBody.parse(request.body);
    return answerPatiently(reply, async (left) => {
      const planned = await thought(brain.blueprint({ request_id: request.id, ...asked }, AbortSignal.any([stopping, left])));
      if (planned.type === "planned") {
        await charge(device, request.id, planned.model, planned.usage);
        app.log.info({ kind: planned.blueprint.kind, facts: planned.blueprint.facts.length, parts: planned.blueprint.parts.length, model: planned.model }, "VENOM planned a build");
      }
      return BlueprintReply.parse(planned);
    });
  });

  app.post("/v1/builds/craft", { bodyLimit }, async (request, reply) => {
    const device = requireSignedIn(request);
    const asked = CraftBody.parse(request.body);
    return answerPatiently(reply, async (left) => {
      const signal = AbortSignal.any([stopping, left]);
      const crafted = await thought(brain.craft({ request_id: request.id, ...asked }, signal));
      if (crafted.type === "failed") {
        return crafted;
      }
      await charge(device, request.id, crafted.model, crafted.usage);
      const rules = await store.ownRules(device.account_id).then(
        (own) => own.map((rule) => rule.words),
        () => null,
      );
      const judged = await Promise.all(
        crafted.craft.actions.map(async (action, index): Promise<RefusedAction[]> => {
          const because = ruinous(action) ?? (rules === null ? (action.kind === "run" || action.kind === "get" ? uncheckedWords : null) : await against(rules, asked.job, action, signal));
          return because === null ? [] : [{ action: index, because }];
        }),
      );
      const refused = judged.flat();
      app.log.info({ as: asked.role, piece: asked.piece.name, actions: crafted.craft.actions.length, refused: refused.length, model: crafted.model }, "VENOM works in the workshop");
      return CraftReply.parse({ ...crafted, refused });
    });
  });
}
