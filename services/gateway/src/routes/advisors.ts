import { AdvisorAdd, AdvisorChange, AdvisorList, advisorLimits, Id } from "@venom/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireSignedIn } from "../auth.ts";
import type { GatewayContext } from "../context.ts";
import { conflict, notFound } from "../errors.ts";

const AdvisorParams = z.strictObject({ advisor_id: Id });

export const advisorWords = {
  gone: "That advisor is no longer attached.",
  full: `VENOM keeps up to ${advisorLimits.advisors} advisors. Remove one to make room.`,
} as const;

export function advisorRoutes(app: FastifyInstance, { store }: GatewayContext): void {
  app.get("/v1/advisors", async (request) => {
    return AdvisorList.parse({ advisors: await store.advisors(requireSignedIn(request).account_id) });
  });

  app.post("/v1/advisors", async (request, reply) => {
    const device = requireSignedIn(request);
    const added = await store.addAdvisor({ device, requestId: request.id, advisor: AdvisorAdd.parse(request.body) });
    if (added === null) {
      throw conflict(advisorWords.full);
    }
    return reply.code(201).send(added);
  });

  app.patch("/v1/advisors/:advisor_id", async (request) => {
    const device = requireSignedIn(request);
    const { advisor_id } = AdvisorParams.parse(request.params);
    const { on, place } = AdvisorChange.parse(request.body);
    const changed = await store.changeAdvisor({ device, requestId: request.id, advisorId: advisor_id, on, place });
    if (changed === null) {
      throw notFound(advisorWords.gone);
    }
    return changed;
  });

  app.delete("/v1/advisors/:advisor_id", async (request, reply) => {
    const device = requireSignedIn(request);
    const { advisor_id } = AdvisorParams.parse(request.params);
    if (!(await store.removeAdvisor({ device, requestId: request.id, advisorId: advisor_id }))) {
      throw notFound(advisorWords.gone);
    }
    return reply.code(204).send();
  });
}
