import { Id, OwnRuleAdd, OwnRuleList, ruleLimits } from "@venom/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireSignedIn } from "../auth.ts";
import type { GatewayContext } from "../context.ts";
import { conflict, notFound } from "../errors.ts";

const RuleParams = z.strictObject({ rule_id: Id });

export const ruleWords = {
  gone: "That rule is already gone.",
  full: `VENOM keeps up to ${ruleLimits.rules} of your rules. Remove one to make room.`,
} as const;

export function ruleRoutes(app: FastifyInstance, { store }: GatewayContext): void {
  app.get("/v1/rules", async (request) => {
    return OwnRuleList.parse({ rules: await store.ownRules(requireSignedIn(request).account_id) });
  });

  app.post("/v1/rules", async (request, reply) => {
    const device = requireSignedIn(request);
    const { words } = OwnRuleAdd.parse(request.body);
    const added = await store.addOwnRule({ device, requestId: request.id, words });
    if (added === null) {
      throw conflict(ruleWords.full);
    }
    return reply.code(201).send(added);
  });

  app.delete("/v1/rules/:rule_id", async (request, reply) => {
    const device = requireSignedIn(request);
    const { rule_id } = RuleParams.parse(request.params);
    if (!(await store.removeOwnRule({ device, requestId: request.id, ruleId: rule_id }))) {
      throw notFound(ruleWords.gone);
    }
    return reply.code(204).send();
  });
}
