import { Readable } from "node:stream";
import type { FastifyReply } from "fastify";

export const heartbeatMs = 15_000;

async function* heartbeat(work: Promise<unknown>, everyMs: number): AsyncGenerator<string> {
  const ended = work.then((value) => ({ value }));
  ended.catch(() => undefined);
  yield " ";
  for (;;) {
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), everyMs);
    });
    const settled = await Promise.race([ended, waited]).finally(() => clearTimeout(timer));
    if (settled !== null) {
      yield JSON.stringify(settled.value);
      return;
    }
    yield " ";
  }
}

export function answerPatiently(reply: FastifyReply, work: (left: AbortSignal) => Promise<unknown>, everyMs: number = heartbeatMs): FastifyReply {
  const left = new AbortController();
  reply.raw.once("close", () => left.abort());
  return reply.type("application/json; charset=utf-8").header("cache-control", "no-store").send(Readable.from(heartbeat(work(left.signal), everyMs)));
}
