import type { BlockerKind } from "@venom/contracts";
import type { BlockerView } from "../../../shared/bridge.ts";
import type { IconName } from "./Icon.tsx";

interface Asking {
  readonly label: string;
  readonly icon: IconName;
  readonly title: (balance: number | null) => string;
  readonly whisper: string;
  readonly fix: string;
  readonly fixing: string;
  readonly handed: readonly [string, string];
}

export const blockerWords: Record<BlockerKind, Asking> = {
  offline: {
    label: "No internet",
    icon: "wave",
    title: () => "The internet slipped away",
    whisper: "Your job is safe. I'll bring the Wi-Fi back.",
    fix: "Let VENOM fix it",
    fixing: "Bringing the Wi-Fi back",
    handed: ["Back online", "Your job carries on."],
  },
  company: {
    label: "Company network",
    icon: "shield",
    title: () => "Your work network is holding me back",
    whisper: "It checks secure connections and does not let mine through. Security stays on: I'll write the note your IT team needs.",
    fix: "Write the IT note",
    fixing: "Writing the note for your IT team",
    handed: ["The note for your IT team is copied", "Paste it in a message to them. I carry on once they let me through."],
  },
  key: {
    label: "Model key",
    icon: "lock",
    title: () => "My key to the models stopped working",
    whisper: "I'll open your OpenRouter keys page so you can make a new one.",
    fix: "Open my keys",
    fixing: "Opening your keys page",
    handed: ["Your keys page is open", "Make a new key and give it to my brain. Your job waits."],
  },
  credit: {
    label: "Credit",
    icon: "bolt",
    title: (balance) => (balance === null ? "My thinking credit ran out" : `Only $${balance.toFixed(2)} of thinking left`),
    whisper: "I'll open your credits page. You add it, then say carry on.",
    fix: "Open my credits",
    fixing: "Opening your credits page",
    handed: ["Your credits page is open", "Add credit there, then say carry on."],
  },
  models: {
    label: "Models busy",
    icon: "chip",
    title: () => "My models are catching their breath",
    whisper: "I can carry on with another engine until they're back.",
    fix: "Switch engine",
    fixing: "Moving your job to another engine",
    handed: ["Engine switched", "Your job carries on."],
  },
  brain: {
    label: "Brain",
    icon: "pulse",
    title: () => "My brain went quiet",
    whisper: "Start it again in its window. I carry on by myself the moment it answers.",
    fix: "Got it",
    fixing: "Waiting for my brain",
    handed: ["I'll be right here", "Your job carries on once my brain answers."],
  },
};

export interface BlockerLines {
  readonly label: string;
  readonly title: string;
  readonly whisper: string;
}

export function blockerLines(view: BlockerView): BlockerLines {
  const words = blockerWords[view.kind];
  switch (view.stage) {
    case "ask":
      return { label: words.label, title: words.title(view.balance), whisper: words.whisper };
    case "fixing":
      return { label: words.label, title: words.fixing, whisper: "Hold on, this takes a few seconds." };
    case "handed":
      return { label: words.label, title: words.handed[0], whisper: words.handed[1] };
    case "clear":
      return { label: "All clear", title: "Back on my feet", whisper: "Your job carries on where it stopped." };
  }
}
