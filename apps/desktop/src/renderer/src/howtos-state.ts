import { howToLimits, type GatewayEvent, type HowTo, type KeepTaughtHowTo, type TaughtHowTo, type TaughtLine } from "@venom/contracts";

function pinnedThenNewest(left: HowTo, right: HowTo): number {
  return Number(right.pinned) - Number(left.pinned) || right.updated_at.localeCompare(left.updated_at) || right.id.localeCompare(left.id);
}

export function withHowTo(howtos: readonly HowTo[], howto: HowTo): readonly HowTo[] {
  return [...howtos.filter((existing) => existing.id !== howto.id), howto].sort(pinnedThenNewest);
}

export function withoutHowTo(howtos: readonly HowTo[], howtoId: string): readonly HowTo[] {
  return howtos.some((howto) => howto.id === howtoId) ? howtos.filter((howto) => howto.id !== howtoId) : howtos;
}

export function applyHowToEvent(howtos: readonly HowTo[], event: GatewayEvent): readonly HowTo[] {
  switch (event.type) {
    case "howto":
      return withHowTo(howtos, event.howto);
    case "howto_removed":
      return withoutHowTo(howtos, event.howto_id);
    default:
      return howtos;
  }
}

export function findHowTos(howtos: readonly HowTo[], query: string): readonly HowTo[] {
  const words = query.toLocaleLowerCase().split(/\s+/u).filter((word) => word.length > 0);
  if (words.length === 0) {
    return howtos;
  }
  return howtos.filter((howto) => {
    const text = `${howto.name} ${howto.app ?? ""} ${howto.steps.map((step) => `${step.label} ${step.said} ${step.note ?? ""}`).join(" ")}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export function savedFrom(howtos: readonly HowTo[], taskId: string): HowTo | null {
  return howtos.find((howto) => howto.task_id === taskId) ?? null;
}

function tidy(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

export function toldSoFar(said: readonly TaughtLine[], text: string): readonly TaughtLine[] {
  const told = text.trim().slice(0, howToLimits.told);
  return told === "" ? said : [...said, { speaker: "user" as const, text: told }].slice(-howToLimits.lines);
}

export function askedBack(said: readonly TaughtLine[], draft: TaughtHowTo): readonly TaughtLine[] {
  return draft.question === null ? said : [...said, { speaker: "venom" as const, text: draft.question }].slice(-howToLimits.lines);
}

export function readyToKeep(draft: TaughtHowTo | null, name: string): KeepTaughtHowTo | null {
  if (draft === null || draft.question !== null || draft.steps.length === 0) {
    return null;
  }
  const named = tidy(name).slice(0, howToLimits.name) || draft.name;
  return named === null || named === "" ? null : { name: named, app: draft.app, steps: draft.steps };
}
