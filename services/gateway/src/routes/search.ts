import { engines, SearchReply, SearchRequest, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { GatewayError } from "../errors.ts";

const SearchBody = SearchRequest.omit({ request_id: true });

export function searchRoutes(app: FastifyInstance, { brain, power, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class === "free") {
        return;
      }
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
    } catch (error) {
      app.log.error({ err: error }, "could not record the power the web search used");
    }
  }

  app.post("/v1/search", async (request) => {
    const device = requireSignedIn(request);
    const asked = SearchBody.parse(request.body);
    const reply = await brain.search({ request_id: request.id, ...asked }, stopping).catch((error: unknown) => {
      if (error instanceof BrainError) {
        app.log.warn({ err: error.cause, problem: error.problem }, "the web search did not work");
        throw new GatewayError(503, "internal", "VENOM could not search the web right now. Try again in a moment.");
      }
      throw error;
    });
    if (reply.type === "searched") {
      await charge(device, request.id, reply.model, reply.usage);
      app.log.info({ query: asked.query.slice(0, 120), found: reply.searched.found.length }, "VENOM searched the web");
    }
    return SearchReply.parse(reply);
  });
}
