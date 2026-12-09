import { AddPower, ChooseEngine } from "@venom/contracts";
import { refusePower } from "@venom/power";
import type { FastifyInstance } from "fastify";
import { requireSignedIn } from "../auth.ts";
import type { GatewayContext } from "../context.ts";

export function powerRoutes(app: FastifyInstance, { power, availableEngines, broadcastPower }: GatewayContext): void {
  app.get("/v1/power", async (request) => {
    return power.status(requireSignedIn(request).account_id);
  });

  app.get("/v1/power/history", async (request) => {
    return power.history(requireSignedIn(request).account_id);
  });

  app.get("/v1/power/scores", async (request) => {
    const { account_id } = requireSignedIn(request);
    const status = await power.status(account_id);
    if (!status.owner) {
      throw refusePower.notOwner();
    }
    return power.scores(account_id, status.engine);
  });

  app.post("/v1/power/add", async (request) => {
    const device = requireSignedIn(request);
    const { units } = AddPower.parse(request.body);
    const status = await power.add(device, request.id, units);
    broadcastPower(device.account_id, request.id, status);
    return status;
  });

  app.get("/v1/engines", async (request) => {
    const device = requireSignedIn(request);
    return power.engines(device.account_id, await availableEngines());
  });

  app.put("/v1/engines/current", async (request) => {
    const device = requireSignedIn(request);
    const { engine } = ChooseEngine.parse(request.body);
    const status = await power.choose(device, request.id, engine, await availableEngines());
    broadcastPower(device.account_id, request.id, status);
    return status;
  });
}
