import type { HowToStepKind } from "@venom/contracts";
import type { IconName } from "./Icon.tsx";

export const kindIcon: Record<HowToStepKind, IconName> = {
  click: "tap",
  type: "keyboard",
  key: "keyboard",
  scroll: "scroll",
  open: "app",
  pause: "pause",
  read: "file",
  run: "prompt",
  secret: "lock",
  shortcut: "keyboard",
  draw: "brush",
};

const hues = [
  "from-green-400/30 to-green-700/10",
  "from-sky-400/30 to-sky-700/10",
  "from-amber-300/30 to-amber-700/10",
  "from-violet-400/30 to-violet-700/10",
  "from-rose-400/30 to-rose-700/10",
] as const;

const glyphs: readonly (readonly [RegExp, IconName])[] = [
  [/calc/iu, "grid"],
  [/edge|chrome|firefox|browser|bing|google/iu, "globe"],
  [/outlook|mail/iu, "mail"],
  [/word|notepad|docs|note/iu, "file"],
  [/weather/iu, "sun"],
];

export interface HowToLook {
  readonly glyph: IconName;
  readonly hue: string;
}

export function looksOf({ name, app }: { readonly name: string; readonly app: string | null }): HowToLook {
  const named = `${app ?? ""} ${name}`;
  const glyph = glyphs.find(([pattern]) => pattern.test(named))?.[1] ?? "app";
  const seed = [...named].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return { glyph, hue: hues[seed % hues.length] ?? hues[0] };
}
