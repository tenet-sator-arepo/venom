import type { ConfirmationStrictness, Effect, MakeMove, Observation, Risk, ScreenMark, ScreenMove, ScreenPoint, ScreenSpot } from "@venom/contracts";
import { effectOrder, effectWords, highRisk, opensOutside } from "./rules.ts";

export type MoveVerdict = "go" | "ask" | "refuse";

export interface MoveJudgement {
  readonly verdict: MoveVerdict;
  readonly effects: readonly Effect[];
  readonly risk: Risk;
  readonly because: readonly string[];
}

export type Spot = ScreenSpot;

export type Seen = Pick<Observation, "marks" | "focused">;

type Named = Pick<ScreenMark, "kind" | "name">;

interface Meaning {
  readonly effect: Effect;
  readonly words: RegExp;
}

const pressedMeanings: readonly Meaning[] = [
  {
    effect: "pays",
    words: /\b(?:pay|pay now|buy|buy now|purchase|check ?out|place (?:your )?order|order now|subscribe|donate|tip|payer|acheter|commander|s'abonner|valider (?:la |le )?(?:commande|paiement))\b/,
  },
  {
    effect: "uses_credential",
    words: /\b(?:sign ?in|log ?in|sign-in|log-in|continue with (?:google|microsoft|apple|facebook)|authori[sz]e|allow access|grant access|se connecter|connexion|s'identifier)\b/,
  },
  {
    effect: "deletes",
    words: /\b(?:delete|remove|trash|discard|erase|uninstall|empty (?:the )?(?:bin|trash|recycle bin)|delete forever|supprimer|effacer|retirer|vider)\b/,
  },
  {
    effect: "posts",
    words: /\b(?:send|post|publish|share|tweet|reply|comment|submit|upload|invite|forward|repost|retweet|envoyer|publier|partager|r[ée]pondre|soumettre|commenter|transf[ée]rer)\b/,
  },
];

const asksFirst: ReadonlySet<Effect> = new Set(["pays"]);

const sendingBox = /\b(?:message|reply|comment|chat|post|tweet|write (?:a|an|your)|compose|r[ée]ponse|commentaire)\b/;

const cardDigits = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;

function passesChecksum(digits: string): boolean {
  let sum = 0;
  for (const [index, digit] of [...digits].reverse().entries()) {
    const value = Number(digit) * (index % 2 === 1 ? 2 : 1);
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

function holdsCard(text: string): boolean {
  return [...text.matchAll(cardDigits)].some(([found]) => {
    const digits = found.replace(/\D/g, "");
    return /^[2-6]/.test(digits) && passesChecksum(digits);
  });
}

const secretCommand = /(?:\bget-credential\b|\bread-host\b[^|;\n]*-assecurestring|\bconvertto-securestring\b|\brunas\b|\bsudo\b|-verb\s+["']?runas\b|\bcmdkey\b)/i;

const ruinousCommand = /(?:\b(?:format-volume|diskpart|clear-disk|initialize-disk|remove-partition|bcdedit|vssadmin)\b|\bformat(?:\.com)?\s+[a-z]:|\bcipher\s+\/w\b|\breg\s+delete\s+hk(?:lm|ey_local_machine)\b|\b(?:remove-item|rm|rmdir|rd|del|erase|ri)\b[^|;\n]*?(?:^|[\s"'=(])(?:[a-z]:\\?|\$env:(?:systemroot|windir|systemdrive|programfiles|userprofile|homedrive)\\?|\$home\\?|~\\?|[a-z]:\\(?:windows|program files(?: \(x86\))?|programdata|users)(?:\\[^\\\s"']*)?\\?)(?=["')]?(?:\s|$|;|\|)))/im;

const commandMeanings: readonly Meaning[] = [
  { effect: "deletes", words: /(?:\b(?:remove-\w+|uninstall-\w+|clear-\w+|stop-process|stop-service|format-volume|taskkill|rmdir|rd|rm|del|erase)\b)/i },
  { effect: "posts", words: /\bsend-mailmessage\b/i },
  { effect: "reaches_outside", words: /(?:https?:\/\/|\b(?:curl|wget|invoke-webrequest|invoke-restmethod|iwr|irm|ping|test-netconnection|test-connection|nslookup|resolve-dnsname|winget)\b)/i },
];

function commanded(command: string): { effects: Effect[]; because: string[] } {
  const found = commandMeanings.filter(({ words }) => words.test(command)).map(({ effect }) => effect);
  return { effects: found, because: found.map((effect) => `It runs a command. ${effectWords[effect]}`) };
}

function plain(name: string): string {
  return name.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
}

function area(mark: ScreenMark): number {
  return mark.box.width * mark.box.height;
}

function under(point: ScreenPoint, seen: Seen): ScreenMark | null {
  const hits = seen.marks.filter(
    ({ box }) => point.x >= box.x && point.x < box.x + box.width && point.y >= box.y && point.y < box.y + box.height,
  );
  return hits.reduce<ScreenMark | null>((smallest, mark) => (smallest === null || area(mark) < area(smallest) ? mark : smallest), null);
}

function marked(seen: Seen, id: number | null): ScreenMark | null {
  return id === null ? null : (seen.marks[id - 1] ?? null);
}

function quoted(mark: Named): string {
  return `"${mark.name.length > 60 ? `${mark.name.slice(0, 57)}...` : mark.name}"`;
}

function pressed(mark: Named | null): { effects: Effect[]; because: string[] } {
  if (mark === null || mark.name.length === 0) {
    return { effects: [], because: [] };
  }
  const name = plain(mark.name);
  const found = pressedMeanings.filter(({ words }) => words.test(name)).map(({ effect }) => effect);
  return {
    effects: found,
    because: found.map((effect) => `It presses the ${mark.kind} named ${quoted(mark)}. ${effectWords[effect]}`),
  };
}

function entered(box: ScreenMark | null): { effects: Effect[]; because: string[] } {
  if (box === null || !box.editable || !sendingBox.test(plain(box.name))) {
    return { effects: [], because: [] };
  }
  return { effects: ["posts"], because: [`It presses Enter in the box named ${quoted(box)}, which can send it. ${effectWords.posts}`] };
}

function refused(because: string): MoveJudgement {
  return { verdict: "refuse", effects: [], risk: "high", because: [because] };
}

export const passwordWords = "VENOM never types into a password box. Please type it yourself, then tell VENOM to go on.";
export const ruinousCommandWords = "That command could wipe a whole drive, a disk, Windows itself or your home folder, so VENOM never runs it. Tell VENOM exactly which files or folder you mean instead.";
export const secretCommandWords = "That command needs a password, and VENOM never handles passwords. Please run it yourself, then tell VENOM to go on.";
export const secretBoxWords = "VENOM fills a secret only into a box on the screen. Look again and choose the box that asks for it.";
export const sealedWords = "VENOM asks you for it on a sealed card, and only this computer ever sees it.";
export const closingWords = "That shortcut can close a program with unsaved work, so VENOM never presses it. Save first, then close it with its own button or menu.";
export const cardWords = "VENOM never types a card number. Please type it yourself, then tell VENOM to go on.";
export const unconfirmedMoveWords = "This computer refused a move you had not said yes to.";

function clicked(point: ScreenPoint, seen: Seen, spot: Spot | null): Named[] {
  const read = spot !== null && spot.kind !== "other" && spot.name.length > 0 ? [spot] : [];
  const mark = under(point, seen);
  return [...read, ...(mark !== null ? [mark] : [])];
}

export function judgeMove(
  choice: Pick<MakeMove, "effects" | "move">,
  seen: Seen,
  strictness: ConfirmationStrictness,
  spot: Spot | null = null,
): MoveJudgement {
  const move = choice.move;
  const focused = marked(seen, seen.focused);
  const found: { effects: Effect[]; because: string[] } = { effects: [], because: [] };
  const add = (more: { effects: readonly Effect[]; because: readonly string[] }) => {
    found.effects.push(...more.effects);
    found.because.push(...more.because);
  };

  switch (move.name) {
    case "click": {
      const marks = move.mark !== null ? [marked(seen, move.mark)].filter((mark) => mark !== null) : move.point !== null ? clicked(move.point, seen, spot) : [];
      marks.forEach((target) => add(pressed(target)));
      break;
    }
    case "type": {
      const box = move.mark !== null ? marked(seen, move.mark) : focused;
      if (box?.password === true) {
        return refused(passwordWords);
      }
      if (holdsCard(move.text)) {
        return refused(cardWords);
      }
      if (move.enter) {
        add(entered(box));
      }
      break;
    }
    case "key":
      if (move.key === "enter") {
        add(focused?.editable === true ? entered(focused) : pressed(focused));
      }
      break;
    case "shortcut":
      if (move.keys === "alt+f4") {
        return refused(closingWords);
      }
      if (move.keys.endsWith("enter")) {
        add(focused?.editable === true ? entered(focused) : pressed(focused));
      }
      break;
    case "draw":
      [move.path[0], move.path.at(-1)].forEach((point) => point !== undefined && add(pressed(under(point, seen))));
      break;
    case "open":
      if (opensOutside({ name: "open_app", app: move.app, open: move.open })) {
        add({ effects: ["reaches_outside"], because: [`It opens ${move.open ?? move.app}. ${effectWords.reaches_outside}`] });
      }
      break;
    case "run":
      if (secretCommand.test(move.command)) {
        return refused(secretCommandWords);
      }
      if (ruinousCommand.test(move.command)) {
        return refused(ruinousCommandWords);
      }
      if (holdsCard(move.command)) {
        return refused(cardWords);
      }
      add(commanded(move.command));
      break;
    case "secret": {
      if (marked(seen, move.mark)?.editable !== true) {
        return refused(secretBoxWords);
      }
      return { verdict: "go", effects: ["uses_credential"], risk: "medium", because: [sealedWords] };
    }
    case "scroll":
    case "read":
    case "pause":
      break;
  }

  const effects = effectOrder.filter((effect) => choice.effects.includes(effect) || found.effects.includes(effect));
  const claimed = effects.filter((effect) => !found.effects.includes(effect)).map((effect) => `VENOM's brain said: ${effectWords[effect]}`);
  const asking = effects.some((effect) => asksFirst.has(effect)) || (strictness === "strict" && effects.length > 0);
  const risk: Risk = effects.some((effect) => highRisk.has(effect)) ? "high" : effects.length > 0 ? "medium" : "low";
  return { verdict: asking ? "ask" : "go", effects, risk, because: [...new Set([...found.because, ...claimed])] };
}

export function refusesMove(move: ScreenMove, seen: Seen, spot: Spot | null, confirmed: boolean): string | null {
  const judgement = judgeMove({ effects: [], move }, seen, "standard", spot);
  if (judgement.verdict === "refuse") {
    return judgement.because[0] ?? unconfirmedMoveWords;
  }
  return judgement.verdict === "ask" && !confirmed ? unconfirmedMoveWords : null;
}
