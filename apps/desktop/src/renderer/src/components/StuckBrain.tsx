import type { StuckBrain, StuckEngine } from "@venom/contracts";
import { Icon } from "./Icon.tsx";
import { LevelBadge, levelView } from "./ModelsPlace.tsx";

export interface StuckLook {
  readonly eyebrow: string;
  readonly title: string;
  readonly why: string | null;
  readonly busy: string;
  readonly keepIcon: "retry" | "play";
}

export function stuckLook({ reason, engine, stronger }: StuckBrain): StuckLook {
  if (reason === "struggling" || stronger === null) {
    return { eyebrow: "Paused · job safe", title: "Oh buddy, my brain isn't thinking well", why: null, busy: "Switching", keepIcon: "retry" };
  }
  const good = levelView[stronger.level].good;
  return {
    eyebrow: "Before I start",
    title: `This one's a big job for ${engine.name}`,
    why: `${engine.name} is made for ${levelView[engine.level].word.toLowerCase()} jobs. ${stronger.name} does ${levelView[stronger.level].word.toLowerCase()} ones better: ${good.charAt(0).toLowerCase()}${good.slice(1)}`,
    busy: "Starting",
    keepIcon: "play",
  };
}

function Engine({ engine, next }: { readonly engine: StuckEngine; readonly next: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={`truncate text-[15px] font-bold ${next ? "text-ink" : "text-ink-muted"}`}>{engine.name}</span>
      <LevelBadge level={engine.level} />
    </span>
  );
}

export function EngineSwitch({ stuck }: { readonly stuck: StuckBrain }) {
  return (
    <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-linear-to-b from-status-wait/[0.14] to-status-wait/[0.04] px-3.5 py-3 shadow-[0_0_0_1px_rgba(255,201,60,0.4)]">
      <Engine engine={stuck.engine} next={stuck.stronger === null} />
      {stuck.stronger !== null && (
        <span className="flex min-w-0 items-center gap-3">
          <Icon name="arrow" className="h-4 w-4 shrink-0 text-status-wait" />
          <Engine engine={stuck.stronger} next />
        </span>
      )}
    </div>
  );
}

export function stuckChoices(stuck: StuckBrain, choices: readonly string[]): { readonly switching: string | null; readonly keep: string } {
  return stuck.stronger === null ? { switching: null, keep: choices[0] ?? "Keep trying" } : { switching: choices[0] ?? null, keep: choices[1] ?? "Keep trying" };
}
