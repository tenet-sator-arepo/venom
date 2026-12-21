import { engines, Id, LearnSkill, SkillLearned, skillLimits, type Skill, type SkillDraft, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import { addUsage } from "@venom/memory";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { conflict, GatewayError, notFound } from "../errors.ts";

const SkillParams = z.strictObject({ skill_id: Id });
const learnBodyLimit = skillLimits.taught * 4 + 64 * 1024;

const draftOf = ({ name, purpose, steps, tricks }: Skill): SkillDraft => ({ name, purpose, steps, tricks });

function isFull(error: unknown): boolean {
  return typeof error === "object" && error !== null && "constraint_name" in error && error.constraint_name === "skills_limit";
}

export function skillRoutes(app: FastifyInstance, { brain, power, skills, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class === "free") {
        return;
      }
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
    } catch (error) {
      app.log.error({ err: error }, "could not record the power learning used");
    }
  }

  app.get("/v1/skills", async (request) => {
    const device = requireSignedIn(request);
    return skills.list(device.account_id);
  });

  app.delete("/v1/skills/:skill_id", async (request, reply) => {
    const device = requireSignedIn(request);
    const { skill_id } = SkillParams.parse(request.params);
    if (!(await skills.remove(device.account_id, skill_id))) {
      throw notFound("VENOM has no such skill.");
    }
    return reply.code(204).send();
  });

  app.post("/v1/skills/learn", { bodyLimit: learnBodyLimit }, async (request) => {
    const device = requireSignedIn(request);
    const { taught, source } = LearnSkill.parse(request.body);
    const near = await skills.near(device.account_id, `${source.title}\n${taught}`, request.id, skillLimits.known);
    const reply = await brain.learn({ request_id: request.id, taught, source, known: near.skills.map(draftOf) }, stopping).catch((error: unknown) => {
      if (error instanceof BrainError) {
        app.log.warn({ err: error.cause, problem: error.problem }, "the learner did not work");
        throw new GatewayError(503, "internal", "VENOM could not learn from this right now. Try again in a moment.");
      }
      throw error;
    });
    if (reply.type === "failed") {
      throw new GatewayError(503, "internal", "VENOM could not learn from this right now. Try again in a moment.");
    }
    const { action, to, skill } = reply.verdict;
    const into = action === "add" && to !== null ? (near.skills[to - 1] ?? null) : null;
    if (skill === null || action === "none") {
      await charge(device, request.id, reply.model, addUsage(near.usage, reply.usage));
      app.log.info({ source: source.title }, "VENOM found no skill to learn here");
      return SkillLearned.parse({ action: "none", skill: null });
    }
    const kept = await skills.keep(device.account_id, request.id, skill, source, into?.id ?? null).catch((error: unknown) => {
      if (isFull(error)) {
        throw conflict(`VENOM keeps at most ${skillLimits.skills} skills. Remove one before it learns more.`);
      }
      throw error;
    });
    if (kept === null) {
      throw notFound("VENOM has no such skill.");
    }
    await charge(device, request.id, reply.model, addUsage(near.usage, reply.usage, kept.usage));
    app.log.info(
      { skill: kept.skill.name, version: kept.skill.version, steps: kept.skill.steps.length, tricks: kept.skill.tricks.length, sources: kept.skill.sources.length },
      into === null ? "VENOM learned a new skill" : "VENOM added to a skill it already had",
    );
    return SkillLearned.parse({ action: into === null ? "new" : "added", skill: kept.skill });
  });
}
