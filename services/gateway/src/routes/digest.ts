import { DigestReply, DigestRequest, digestLimits, engines, type TokenUsage } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { requireSignedIn } from "../auth.ts";
import { BrainError } from "../brain.ts";
import type { GatewayContext } from "../context.ts";
import { GatewayError } from "../errors.ts";

const AskBody = DigestRequest.omit({ request_id: true });
const askBodyLimit = digestLimits.part * 6 + 16 * 1024;

export function digestRoutes(app: FastifyInstance, { brain, power, stopping, broadcastPower }: GatewayContext): void {
  async function charge(device: DeviceRef, requestId: string, model: string, usage: TokenUsage): Promise<void> {
    try {
      const { engine } = await power.status(device.account_id);
      if (engines[engine].class === "free") {
        return;
      }
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model, usage }));
    } catch (error) {
      app.log.error({ err: error }, "could not record the power the part reader used");
    }
  }

  app.post("/v1/digest", { bodyLimit: askBodyLimit }, async (request) => {
    const device = requireSignedIn(request);
    const asked = AskBody.parse(request.body);
    const reply = await brain.digest({ request_id: request.id, ...asked }, stopping).catch((error: unknown) => {
      if (error instanceof BrainError) {
        app.log.warn({ err: error.cause, problem: error.problem }, "the part reader did not work");
        throw new GatewayError(503, "internal", "VENOM could not read that part of the file right now. Try again in a moment.");
      }
      throw error;
    });
    if (reply.type === "digested") {
      await charge(device, request.id, reply.model, reply.usage);
    }
    return DigestReply.parse(reply);
  });
}
