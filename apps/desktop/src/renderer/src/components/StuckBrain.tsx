import type { StuckBrain, StuckEngine } from "@venom/contracts";
import { Icon } from "./Icon.tsx";
import { LevelBadge } from "./ModelsPlace.tsx";

export const stuckTitle = "Oh buddy, my brain isn't thinking well";

export const stuckEyebrow = "Paused · job safe";

function Engine({ engine, next }: { readonly engine: StuckEngine; readonly next: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={`truncate text-[13.5px] font-semibold ${next ? "text-white" : "text-white/55"}`}>{engine.name}</span>
      <LevelBadge level={engine.level} />
    </span>
  );
}

export function EngineSwitch({ stuck }: { readonly stuck: StuckBrain }) {
  return (
    <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-status-wait/25 bg-status-wait/[0.05] px-3.5 py-2.5">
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
