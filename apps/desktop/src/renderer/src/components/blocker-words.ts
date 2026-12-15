import type { BlockerKind } from "@venom/contracts";
import type { BlockerView } from "../../../shared/bridge.ts";
import type { IconName } from "./Icon.tsx";

interface Asking {
  readonly label: string;
  readonly icon: IconName;
  readonly title: (balance: number | null) => string;
  readonly whisper: string;
  readonly fix: string | null;
  readonly fixIcon: IconName;
  readonly fixing: string;
  readonly handed: readonly [string, string];
  readonly still: string;
}

export const blockerWords: Record<BlockerKind, Asking> = {
  offline: {
    label: "No internet",
    icon: "wave",
    title: () => "The internet slipped away",
    whisper: "Your job is safe. I can bring the Wi-Fi back, or fix it yourself and click Reload.",
    fix: "Let VENOM fix it",
    fixIcon: "sparkle",
    fixing: "Bringing the Wi-Fi back",
    handed: ["Wi-Fi is reconnecting", "Click Reload once it's back."],
    still: "Still no internet",
  },
  company: {
    label: "Company network",
    icon: "shield",
    title: () => "This network won't let me through",
    whisper: "I already tried the certificates Windows trusts. This one isn't among them, so security stays on.",
    fix: "Write the IT note",
    fixIcon: "copy",
    fixing: "Writing the note for your IT team",
    handed: ["The note for your IT team is copied", "Paste it in a message to them. Click Reload once they let me through."],
    still: "The network still blocks me",
  },
  key: {
    label: "Model key",
    icon: "lock",
    title: () => "My key to the models stopped working",
    whisper: "Make a new key on OpenRouter, give it to my brain, then click Reload.",
    fix: "Open my keys",
    fixIcon: "globe",
    fixing: "Opening your keys page",
    handed: ["Your keys page is open", "Make a new key, give it to my brain, then click Reload."],
    still: "That key doesn't work either",
  },
  credit: {
    label: "Credit",
    icon: "bolt",
    title: (balance) => (balance === null ? "My thinking credit ran out" : `Only $${balance.toFixed(2)} of thinking left`),
    whisper: "Add credit on OpenRouter, then click Reload.",
    fix: "Open my credits",
    fixIcon: "globe",
    fixing: "Opening your credits page",
    handed: ["Your credits page is open", "Add credit there, then click Reload."],
    still: "The credit hasn't arrived yet",
  },
  models: {
    label: "Models busy",
    icon: "chip",
    title: () => "My models are catching their breath",
    whisper: "I can carry on with another engine until they're back.",
    fix: "Switch engine",
    fixIcon: "sparkle",
    fixing: "Moving your job to another engine",
    handed: ["Engine switched", "Click Reload and I'll try it."],
    still: "The models are still busy",
  },
  brain: {
    label: "Brain",
    icon: "pulse",
    title: () => "My brain went quiet",
    whisper: "Your job is safe. Start my brain again in its window, then click Reload.",
    fix: null,
    fixIcon: "retry",
    fixing: "Waiting for my brain",
    handed: ["Start my brain again", "Then click Reload."],
    still: "My brain didn't come back",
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
    case "checking":
      return { label: words.label, title: "Checking again", whisper: "One moment." };
    case "still":
      return { label: words.label, title: words.still, whisper: "Give it a moment and click Reload again." };
    case "clear":
      return { label: "All clear", title: "Back on my feet", whisper: "Your job is waiting right where it stopped." };
  }
}
