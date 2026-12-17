import type { CompanionView } from "./companion-state.ts";
import { headLook, headView, type HeadLook } from "./head-view.ts";
import type { CallState } from "./voice/call.ts";

export interface TalkLook extends HeadLook {
  readonly heard: string | null;
}

export function talkLook(live: CompanionView, call: CallState, said: string | null, told: string | null): TalkLook {
  if (live.kind === "stuck") {
    return { mode: "rest", words: live.question.question, choices: live.question.choices.map((words) => ({ words, kind: "say" })), heard: null };
  }
  const view = headView(live, true);
  const look = view === null ? { mode: "rest" as const, words: call.note ?? "", choices: [] } : headLook(view, call, view.line?.key === told);
  const echoed = call.heard !== null && look.words === `"${call.heard}"`;
  return { ...look, words: echoed ? "Hmm..." : look.words, heard: call.phase === "waiting" || call.phase === "speaking" ? said : null };
}

export function orbWords(call: CallState, working: boolean): string {
  switch (call.phase) {
    case "asking":
    case "hearing":
      return "One moment";
    case "listening":
      return "Stop talking and I send it";
    case "speaking":
      return "Tap to interrupt me";
    case "waiting":
      return working ? "Tap to add something" : "Tap to speak again";
    case "away":
      return "Tap to speak";
  }
}
