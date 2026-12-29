import type { HowTo, HowToStepKind } from "@venom/contracts";

export type HowToShelf = "all" | "pinned" | "self" | "taught";
export type Thing = "bag" | "bin" | "calculator" | "calendar" | "chat" | "code" | "cursor" | "download" | "folder" | "globe" | "key" | "keyboard" | "lens" | "mail" | "music" | "page" | "phone" | "picture" | "server" | "sheet" | "terminal" | "video";

export interface ThingLook {
  readonly thing: Thing;
  readonly body: string;
  readonly trim: string;
  readonly light: string;
}

const named: readonly (readonly [RegExp, Thing])[] = [
  [/delet|remov|clean|trash|uninstall/iu, "bin"],
  [/android|iphone|phone|mobile|whatsapp/iu, "phone"],
  [/host|deploy|server|workflow|docker|cloud|database/iu, "server"],
  [/mail|outlook|inbox|invoice/iu, "mail"],
  [/excel|sheet|budget|table|csv/iu, "sheet"],
  [/beat|music|song|audio|sound/iu, "music"],
  [/photo|image|picture|draw|design|logo/iu, "picture"],
  [/video|youtube|film|movie/iu, "video"],
  [/calc|sum\b|add numbers/iu, "calculator"],
  [/calendar|meeting|schedule|week|month/iu, "calendar"],
  [/password|sign.?in|log.?in|account/iu, "key"],
  [/message|chat|teams|slack|reply/iu, "chat"],
  [/buy|shop|order|cart|price/iu, "bag"],
  [/folder|files?\b/iu, "folder"],
  [/download|install/iu, "download"],
  [/changes|news|read|report|note|word|document/iu, "page"],
  [/python|node|git|repo|code|release|version/iu, "code"],
  [/find|search|look|check/iu, "lens"],
  [/chrome|edge|web|site|browser|page/iu, "globe"],
];
const byStep: Record<HowToStepKind, Thing> = { click: "cursor", type: "keyboard", key: "keyboard", shortcut: "keyboard", scroll: "globe", open: "cursor", pause: "calendar", read: "page", run: "terminal", secret: "key", draw: "picture" };
const paints = [
  ["#1558ff", "#a9d4ff"],
  ["#ff3d1f", "#ffd3c2"],
  ["#ffb000", "#fff0bd"],
  ["#00a368", "#b6ffdd"],
  ["#7a2dff", "#ddc6ff"],
  ["#ff2f86", "#ffcbe1"],
  ["#00a5c9", "#c2f6ff"],
  ["#e9e4d8", "#23d26a"],
] as const;
const cream = "#e9e4d8";

export function thingOf({ name, app, steps }: HowTo): Thing {
  const words = `${name} ${app ?? ""}`;
  const known = named.find(([pattern]) => pattern.test(name)) ?? named.find(([pattern]) => pattern.test(words));
  return known?.[1] ?? byStep[steps.at(-1)?.kind ?? "click"];
}

export function lookOf(howto: HowTo): ThingLook {
  const seed = [...howto.name].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973, 7);
  const [body, trim] = paints[seed % paints.length] ?? paints[0];
  return { thing: thingOf(howto), body, trim, light: body === cream ? trim : body };
}

export function onShelf(howto: HowTo, shelf: HowToShelf): boolean {
  return shelf === "all" || (shelf === "pinned" ? howto.pinned : (howto.learned === "self") === (shelf === "self"));
}

export function provenWords({ applied, worked }: HowTo): string {
  return applied === 0 ? "New" : `${Math.round((worked / applied) * 100)}%`;
}

export function lastedWords(seconds: number | null): string | null {
  return seconds === null ? null : seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}
