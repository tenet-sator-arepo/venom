import type { ChecklistStep } from "@venom/contracts";
import { pipeLook } from "../pipe-look.ts";
import { Icon } from "./Icon.tsx";

export type PipeTone = "green" | "amber";

const liquid = {
  green: "linear-gradient(180deg, #b4ffcc 0%, #2bf466 45%, #0d9a3a 100%)",
  amber: "linear-gradient(180deg, #fff0bf 0%, #ffc93c 45%, #c98a00 100%)",
} as const;

const orb = {
  green: "radial-gradient(circle at 40% 35%, #ffffff 0%, #b9ffcf 30%, #2bf466 60%, rgba(31,242,92,0.2) 100%)",
  amber: "radial-gradient(circle at 40% 35%, #ffffff 0%, #ffe7b8 30%, #f2c46d 60%, rgba(242,196,109,0.2) 100%)",
} as const;

const stream = "repeating-linear-gradient(115deg, rgba(255,255,255,0) 0 10px, rgba(255,255,255,0.28) 10px 14px, rgba(255,255,255,0) 14px 24px)";

export function Pipe({ steps, tone = "green", done = false }: { readonly steps: readonly ChecklistStep[]; readonly tone?: PipeTone; readonly done?: boolean }) {
  const look = pipeLook(steps, done);
  const total = steps.length;
  const amber = tone === "amber" && !done;
  return (
    <div className="relative flex items-center gap-3">
      <div
        role="progressbar"
        aria-label="How far VENOM is"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(look.fill * 100)}
        className="relative mr-3 h-4 flex-1 rounded-full bg-linear-to-b from-white/[0.08] to-white/[0.02] shadow-[0_0_0_1px_rgba(255,255,255,0.12),inset_0_3px_7px_rgba(0,0,0,0.85)] light:from-[#e3ebe6] light:to-[#f4f8f5] light:shadow-[0_0_0_1px_#d6e2da,inset_0_3px_6px_rgba(20,60,35,0.18)]"
      >
        <span
          className={`absolute top-[1.5px] bottom-[1.5px] left-[1.5px] overflow-hidden rounded-full transition-[width] duration-700 ease-ui ${amber ? "shadow-[0_0_18px_-2px_rgba(255,201,60,0.9)]" : "shadow-[0_0_18px_-2px_rgba(31,242,92,0.95),0_0_4px_rgba(77,255,124,0.8)]"}`}
          style={{ width: `calc(${look.fill * 100}% - 3px)`, background: liquid[amber ? "amber" : "green"] }}
        >
          <span className={`absolute inset-0 ${amber ? "" : "animate-flow"}`} style={{ background: stream, backgroundSize: "48px 100%" }} />
        </span>
        {Array.from({ length: Math.max(total - 1, 0) }, (_, index) => (
          <span
            key={index}
            className={`absolute top-1/2 z-[2] -mt-1 -ml-1 h-2 w-2 rounded-full border-[1.5px] ${index < look.lit ? "border-[#b6ffca] bg-[#0b2b15] shadow-[0_0_8px_rgba(77,255,124,0.9)]" : "border-ink-faint/60 bg-base"}`}
            style={{ left: `${((index + 1) / total) * 100}%` }}
          />
        ))}
        {!done && (
          <span
            className={`absolute top-1/2 z-[3] -mt-[11px] -ml-[11px] h-[22px] w-[22px] rounded-full transition-[left] duration-700 ease-ui ${amber ? "shadow-[0_0_22px_4px_rgba(242,196,109,0.8),0_0_46px_10px_rgba(242,196,109,0.3)]" : "shadow-[0_0_22px_4px_rgba(31,242,92,0.85),0_0_46px_10px_rgba(31,242,92,0.35)]"}`}
            style={{ left: `${look.fill * 100}%`, background: orb[amber ? "amber" : "green"] }}
          >
            <span className={`absolute -inset-2 animate-ping rounded-full border-[1.5px] ${amber ? "border-status-wait/60" : "border-green-400/55"}`} />
          </span>
        )}
        <span
          className={`absolute top-1/2 -right-2 z-[3] -mt-[13px] grid h-[26px] w-[26px] place-items-center rounded-full ${done ? "bg-[radial-gradient(circle_at_40%_35%,#e9ffef,#4dff7c_55%,#13b347)] text-[#031a0a] shadow-[0_0_26px_6px_rgba(31,242,92,0.75)]" : "border-[1.5px] border-dashed border-ink-faint/70 bg-base text-ink-muted"}`}
        >
          <Icon name={done ? "check" : "flag"} className="h-3 w-3" />
        </span>
      </div>
      {look.at !== null && (
        <span className="shrink-0 font-mono text-[12px] text-ink-muted">
          <b className={`font-semibold ${amber ? "text-status-wait" : "text-green-300"}`}>{look.at}</b> / {total}
        </span>
      )}
    </div>
  );
}
