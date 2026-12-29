import { StartJob, type Task } from "@venom/contracts";
import { refusePower, spec } from "@venom/power";
import type { FastifyInstance } from "fastify";
import { requireSignedIn } from "../auth.ts";
import type { GatewayContext } from "../context.ts";
import { conflict } from "../errors.ts";

const jobBodyLimit = 256 * 1024;

const unfinished: ReadonlySet<Task["status"]> = new Set(["failed", "cancelled", "stopped"]);

export function jobRoutes(app: FastifyInstance, { loop, goals, power, acting, availableEngines, broadcastTask }: GatewayContext): void {
  app.post("/v1/jobs/start", { bodyLimit: jobBodyLimit }, async (request, reply) => {
    const device = requireSignedIn(request);
    const { goal, title, brief, resumes, part } = StartJob.parse(request.body);
    const target = await loop.target(device);
    if (target === null) {
      throw conflict("VENOM needs a computer that is on to do this job, buddy.");
    }
    await acting.ensureCanAct({ id: target.id, account_id: device.account_id });
    await power.admit(device.account_id, await availableEngines());
    const left = await power.status(device.account_id);
    if (left.answers_left <= 1) {
      throw left.engine_class === "free" ? refusePower.freeUsedUp(spec(left.engine), left.free_daily_answers) : refusePower.noPower(spec(left.engine));
    }
    const before = resumes === null ? null : await goals.state(device.account_id, resumes);
    const picksUp = before !== null && unfinished.has(before.status) ? before.id : null;
    const begun = await loop.begin(device, goal, target, request.id, picksUp, false, false, part);
    const task = (await goals.track(device.account_id, begun.id, begun.checklist, title)) ?? begun;
    broadcastTask(device.account_id, request.id, task);
    loop.run(task, target, request.id, null, null, false, null, brief);
    app.log.info({ job: title, sources: brief.sources.length, carries_on: picksUp !== null }, "VENOM started a saved job");
    return reply.code(201).send(task);
  });
}
