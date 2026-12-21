import { ComprehendReply, ComprehendRequest, comprehendLimits, engines, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { GatewayError } from "../errors.ts";

const AskBody = ComprehendRequest.omit({ request_id: true });
const askBodyLimit = comprehendLimits.pictures * comprehendLimits.picture + comprehendLimits.files * comprehendLimits.text * 6 + 1024 * 1024;

export function comprehendRoutes(app: FastifyInstance, { brain, power, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class === "free") {
        return;
      }
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
    } catch (error) {
      app.log.error({ err: error }, "could not record the power the reader used");
    }
  }

  app.post("/v1/comprehend", { bodyLimit: askBodyLimit }, async (request) => {
    const device = requireSignedIn(request);
    const asked = AskBody.parse(request.body);
    const reply = await brain.comprehend({ request_id: request.id, ...asked }, stopping).catch((error: unknown) => {
      if (error instanceof BrainError) {
        app.log.warn({ err: error.cause, problem: error.problem }, "the reader did not work");
        throw new GatewayError(503, "internal", "VENOM could not think about this job right now. Try again in a moment.");
      }
      throw error;
    });
    if (reply.type === "comprehended") {
      await charge(device, request.id, reply.model, reply.usage);
    }
    return ComprehendReply.parse(reply);
  });
}
