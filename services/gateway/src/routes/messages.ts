import { engines, MessageHistory, RetryAnswer, SendMessage, SendMessageAccepted, type EngineId, type HowTo, type MemoryItem, type Message, type PowerStatus, type Task } from "@venom/contracts";
import type { DeviceRef, Kept } from "@venom/db";
import { PowerError } from "@venom/power";
import { SafetyError } from "@venom/safety";
import { TaskError } from "@venom/tasks";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { requireSignedIn } from "../auth.ts";
import type { GatewayContext } from "../context.ts";
import { decide, obey, type Command } from "../chat.ts";
import { converse, type Question } from "../conversation.ts";
import { conflict, GatewayError, notFound, unsaved } from "../errors.ts";
import { RequestTrace } from "../live-hub.ts";
import { switchedWords } from "../words.ts";

const notDone = "VENOM could not do that. Try again.";

type Meant = Command | { readonly kind: "apart"; readonly chat: boolean };

const HistoryQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export function messageRoutes(app: FastifyInstance, context: GatewayContext): void {
  const { store, hub, requests, brain, power, memory, tasks, goals, loop, identity, stopping, track, availableEngines, broadcastPower, broadcastMemory, broadcastTask, broadcastKept, broadcastHowTo } = context;
  const answering = new Set<string>();

  async function save(device: DeviceRef, requestId: string, text: string, log: FastifyBaseLogger): Promise<Message> {
    try {
      const message = await store.recordMessage({ device, requestId, speaker: "user", text });
      requests.asked(message);
      return message;
    } catch (error) {
      log.error({ err: error }, "could not record the message");
      throw unsaved();
    }
  }

  function start(device: DeviceRef, traceId: string, question: Question, log: FastifyBaseLogger, engine: EngineId, spoken = false): string {
    const trace = new RequestTrace(hub, requests, device.account_id, traceId);
    trace.accepted({ request_id: question.requestId, message_id: question.message.id });
    if (question.kind === "new") {
      trace.message(question.message);
    }
    track(answerIn(trace, device, question, log, engine, spoken));
    return trace.requestId;
  }

  function answerIn(trace: RequestTrace, device: DeviceRef, question: Question, log: FastifyBaseLogger, engine: EngineId, spoken: boolean, chat = false): Promise<void> {
    answering.add(question.requestId);
    const onPower = (status: PowerStatus, eventId: string) => broadcastPower(device.account_id, eventId, status);
    const onMemory = (item: MemoryItem, eventId: string) => broadcastMemory(device.account_id, eventId, item);
    const onTask = (task: Task, eventId: string) => broadcastTask(device.account_id, eventId, task);
    const onKept = (kept: Kept, eventId: string) => broadcastKept(device.account_id, eventId, kept);
    const onHowTo = (howto: HowTo, eventId: string) => broadcastHowTo(device.account_id, eventId, howto);
    return converse({ store, brain, power, memory, tasks, identity, loop, engine, spoken, chat, trace, device, signal: stopping, log, onPower, onMemory, onTask, onKept, onHowTo }, question).finally(() => {
      answering.delete(question.requestId);
    });
  }

  async function apart(trace: RequestTrace, device: DeviceRef, message: Message, chat: boolean, spoken: boolean, log: FastifyBaseLogger): Promise<string | null> {
    try {
      const engine = await power.admit(device.account_id, await availableEngines());
      await answerIn(trace, device, { kind: "new", message, requestId: trace.requestId }, log, engine, spoken, chat);
      return null;
    } catch (error) {
      if (error instanceof PowerError) {
        return error.message;
      }
      throw error;
    }
  }

  async function carryOut(device: DeviceRef, requestId: string, message: Message, command: Command, spoken: boolean, log: FastifyBaseLogger): Promise<void> {
    const trace = new RequestTrace(hub, requests, device.account_id, requestId);
    trace.accepted({ request_id: requestId, message_id: message.id });
    trace.message(message);
    try {
      const meant = await heard(device, requestId, command, log);
      const text = meant.kind === "apart" ? await apart(trace, device, message, meant.chat, spoken, log) : await answerOf(device, requestId, meant, log);
      if (text === null) {
        return;
      }
      trace.message(await store.recordMessage({ device, requestId, speaker: "venom", text }));
      trace.completed();
    } catch (error) {
      log.error({ err: error }, "could not record the reply to a chat command");
      trace.failed(notDone);
    }
  }

  async function heard(device: DeviceRef, requestId: string, command: Command, log: FastifyBaseLogger): Promise<Meant> {
    if (command.kind !== "guide" || command.word !== null || command.chosen) {
      return command;
    }
    const reply = await brain.judge({ request_id: requestId, text: command.text, question: command.question, goal: command.goal }, stopping).catch((error: unknown) => {
      log.warn({ err: error }, "the brain could not judge her words, so they reach the job as they are");
      return null;
    });
    if (reply === null || reply.type === "failed") {
      return command;
    }
    try {
      const { engine } = await power.status(device.account_id);
      broadcastPower(device.account_id, uuidv7(), await power.charge({ device, requestId, engine, model: reply.model, usage: reply.usage }));
    } catch (error) {
      log.error({ err: error }, "could not record the power judging her words used");
    }
    switch (reply.kind) {
      case "stop":
        return { kind: "stop" };
      case "carry_on":
        return { ...command, word: "yes" };
      case "engine":
        return reply.engine === null ? command : switched(device, requestId, reply.engine);
      case "chat":
      case "job":
        return { kind: "apart", chat: reply.kind === "chat" };
      case "words":
        return command;
    }
  }

  async function switched(device: DeviceRef, requestId: string, engine: EngineId): Promise<Command> {
    try {
      broadcastPower(device.account_id, uuidv7(), await power.choose(device, requestId, engine, await availableEngines()));
      return { kind: "say", text: switchedWords(engines[engine].name) };
    } catch (error) {
      if (error instanceof PowerError) {
        return { kind: "say", text: error.message };
      }
      throw error;
    }
  }

  async function answerOf(device: DeviceRef, requestId: string, command: Command, log: FastifyBaseLogger): Promise<string> {
    try {
      return await obey(context, device, requestId, command);
    } catch (error) {
      if (error instanceof TaskError || error instanceof SafetyError || error instanceof GatewayError) {
        return error.message;
      }
      log.error({ err: error, command: command.kind }, "a chat command failed");
      return notDone;
    }
  }

  app.get("/v1/messages", async (request) => {
    const device = requireSignedIn(request);
    const { limit } = HistoryQuery.parse(request.query);
    const live = requests.capture(device.account_id);
    return MessageHistory.parse(live.history(await store.listConversation(device.account_id, limit)));
  });

  app.post("/v1/messages", async (request, reply) => {
    const device = requireSignedIn(request);
    const { text, spoken } = SendMessage.parse(request.body);
    const command = await decide(tasks, goals, device.account_id, text);
    if (command !== null) {
      const message = await save(device, request.id, text, request.log);
      track(carryOut(device, request.id, message, command, spoken, request.log));
      return reply.code(202).send(SendMessageAccepted.parse({ request_id: request.id }));
    }
    const engine = await power.admit(device.account_id, await availableEngines());
    const message = await save(device, request.id, text, request.log);
    const requestId = start(device, request.id, { kind: "new", message, requestId: request.id }, request.log, engine, spoken);
    return reply.code(202).send(SendMessageAccepted.parse({ request_id: requestId }));
  });

  app.post("/v1/messages/retry", async (request, reply) => {
    const device = requireSignedIn(request);
    const { request_id } = RetryAnswer.parse(request.body);
    const asked = await store.findRequest(device.account_id, request_id);
    if (asked === null) {
      throw notFound("There is no message to answer again.");
    }
    if (asked.answered) {
      throw conflict("VENOM already answered this message.");
    }
    const engine = await power.admit(device.account_id, await availableEngines());
    if (answering.has(request_id)) {
      throw conflict("VENOM is still answering this message.");
    }
    const requestId = start(device, request.id, { kind: "retry", message: asked.question, requestId: request_id }, request.log, engine);
    return reply.code(202).send(SendMessageAccepted.parse({ request_id: requestId }));
  });
}
