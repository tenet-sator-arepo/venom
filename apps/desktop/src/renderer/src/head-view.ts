import type { Task } from "@venom/contracts";
import { briefWords } from "./chat-folds.ts";
import type { CompanionView } from "./companion-state.ts";

export type HeadChoice = { readonly words: string; readonly kind: "say" | "approve" | "decline" };

export interface HeadView {
  readonly task: Task;
  readonly mood: "think" | "talk";
  readonly words: string;
  readonly choices: readonly HeadChoice[];
  readonly busy: boolean;
}

const say = (words: string): HeadChoice => ({ words, kind: "say" });

function plain(text: string): string {
  return text.replace(/\*\*|__|`/gu, "").replace(/^#{1,6}\s+/gmu, "").trim();
}

export function headView(view: CompanionView): HeadView | null {
  switch (view.kind) {
    case "hidden":
    case "stuck":
      return null;
    case "ready": {
      const { last, talk } = view;
      if (last === null || !last.spoken) {
        return null;
      }
      if (talk === null) {
        const told = briefWords(last);
        return { task: last, mood: "talk", words: told === null ? "I stopped there." : `${told}.`, choices: [], busy: false };
      }
      const words = talk.reply !== null ? plain(talk.reply.text) : talk.failure !== null ? "I couldn't answer just now, buddy. Ask me again in a moment." : plain(talk.writing ?? "");
      return { task: last, mood: words === "" ? "think" : "talk", words: words === "" ? "Let me think..." : words, choices: [], busy: false };
    }
    case "working":
      return view.task.spoken ? { task: view.task, mood: "think", words: "On it...", choices: [], busy: true } : null;
    case "waiting":
      return view.task.spoken ? { task: view.task, mood: "talk", words: "I'm holding on, buddy. Say carry on when you're ready.", choices: [say("Carry on")], busy: true } : null;
    case "ask":
    case "pause":
      return view.task.spoken ? { task: view.task, mood: "talk", words: view.question.question, choices: view.question.choices.map(say), busy: true } : null;
    case "confirm":
      return view.task.spoken
        ? { task: view.task, mood: "talk", words: view.move.detail === null ? view.title : `${view.title} ${view.move.detail}`, choices: [{ words: "No", kind: "decline" }, { words: "Yes, do it", kind: "approve" }], busy: true }
        : null;
  }
}

export function talkingMs(words: string): number {
  return Math.min(9000, 900 + words.length * 55);
}
