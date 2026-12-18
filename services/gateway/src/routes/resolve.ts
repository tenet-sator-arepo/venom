import { engines, ResolveReply, ResolveRequest, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { GatewayError } from "../errors.ts";

const AskBody = ResolveRequest.omit({ request_id: true });

export function resolveRoutes(app: FastifyInstance, { brain, power, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class === "free") {
        return;
      }
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
    } catch (error) {
      app.log.error({ err: error }, "could not record the power the finder used");
    }
  }

  app.post("/v1/resolve", async (request) => {
    const device = requireSignedIn(request);
    const { asked, folders } = AskBody.parse(request.body);
    const reply = await brain.resolve({ request_id: request.id, asked, folders }, stopping).catch((error: unknown) => {
      if (error instanceof BrainError) {
        app.log.warn({ err: error.cause, problem: error.problem }, "the finder did not work");
        throw new GatewayError(503, "internal", "VENOM could not work out which folder you meant. Try again in a moment.");
      }
      throw error;
    });
    if (reply.type === "resolved") {
      await charge(device, request.id, reply.model, reply.usage);
    }
    return ResolveReply.parse(reply);
  });
}
