import type { Message, Task } from "@venom/contracts";
import { briefWords } from "./chat-folds.ts";
import type { CompanionView, Talk } from "./companion-state.ts";
import type { HeadMode } from "./head/skull.ts";
import { pieceEnd, type CallState, type Line } from "./voice/call.ts";

export type HeadChoice = { readonly words: string; readonly kind: "say" | "approve" | "decline" | "allow" | "refuse" };

export interface HeadView {
  readonly line: Line | null;
  readonly words: string;
  readonly choices: readonly HeadChoice[];
  readonly busy: boolean;
}

export interface HeadLook {
  readonly mode: HeadMode;
  readonly words: string;
  readonly choices: readonly HeadChoice[];
}

const say = (words: string): HeadChoice => ({ words, kind: "say" });
const thinking = (words: string, busy: boolean): HeadView => ({ line: null, words, choices: [], busy });
const asking = (key: string, words: string, choices: readonly HeadChoice[], tap = false): HeadView => ({ line: { key, words, tap }, words, choices, busy: true });

function plain(text: string): string {
  return text.replace(/\*\*|__|`/gu, "").replace(/^#{1,6}\s+/gmu, "").trim();
}

const spokenHere = (task: Task): boolean => task.spoken && task.origin_device_id === task.target_device_id;

const answerKey = (asked: Message): string => `${asked.id} answer`;

function endingOf(task: Task): HeadView {
  const told = briefWords(task);
  const words = told === null ? "I stopped there." : `${told}.`;
  return { line: { key: task.id, words, tap: false }, words, choices: [], busy: false };
}

function talkingOf(talk: Talk, busy: boolean): HeadView {
  if (talk.reply !== null) {
    const words = plain(talk.reply.text);
    return { line: { key: answerKey(talk.asked), words, tap: false }, words, choices: [], busy };
  }
  const writing = plain(talk.writing ?? "");
  if (talk.failure === null && pieceEnd(writing, 0, true) > 0) {
    return { line: { key: answerKey(talk.asked), words: writing, tap: false, more: true }, words: writing, choices: [], busy };
  }
  return talk.failure === null ? thinking(writing || "Hmm...", busy) : { ...asking(talk.asked.id, "I couldn't answer just now, buddy. Ask me again in a moment.", []), busy };
}

export function headView(view: CompanionView, called: boolean): HeadView | null {
  switch (view.kind) {
    case "hidden":
    case "stuck":
      return null;
    case "ready": {
      const { last, talk } = view;
      if (!called) {
        return null;
      }
      if (talk === null) {
        return last === null ? thinking("Hey buddy.", false) : endingOf(last);
      }
      return talkingOf(talk, false);
    }
    case "working":
      if (!spokenHere(view.task) && !called) {
        return null;
      }
      return called && view.talk !== null ? talkingOf(view.talk, true) : thinking("On it...", true);
    case "waiting":
      return spokenHere(view.task) || called ? asking(`${view.task.id} ${view.task.moves} waiting`, "I'm holding on, buddy. Say carry on when you're ready.", [say("Carry on")]) : null;
    case "ask":
    case "pause":
      return spokenHere(view.task) || called ? asking(`${view.task.id} ${view.task.moves} ${view.question.question}`, view.question.question, view.question.choices.map(say)) : null;
    case "confirm": {
      const words = view.move.detail === null ? view.title : `${view.title} ${view.move.detail}`;
      return spokenHere(view.task) || called ? asking(view.move.id, words, [{ words: "No", kind: "decline" }, { words: "Yes, do it", kind: "approve" }], true) : null;
    }
  }
}

export function headLook(view: HeadView, call: CallState, old: boolean): HeadLook {
  switch (call.phase) {
    case "asking":
      return { mode: "rest", words: "Can I use your microphone, buddy? I need it to hear you.", choices: [{ words: "Not now", kind: "refuse" }, { words: "Allow", kind: "allow" }] };
    case "listening":
      return { mode: "listen", words: view.busy && view.line !== null ? view.words : "I'm listening", choices: view.choices };
    case "hearing":
      return { mode: "think", words: "Hmm...", choices: [] };
    case "waiting":
      if (view.line !== null && (view.busy || !old)) {
        return { mode: "rest", words: view.words, choices: view.choices };
      }
      return { mode: "think", words: view.busy ? view.words : call.heard === null ? "Hmm..." : `"${call.heard}"`, choices: [] };
    case "speaking":
      return { mode: "talk", words: view.words, choices: view.choices };
    case "away":
      return { mode: view.line === null && view.busy ? "think" : "rest", words: call.note ?? view.words, choices: view.choices };
  }
}
