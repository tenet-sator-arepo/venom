import type { MouseEvent, ReactNode } from "react";
import type { Comprehension } from "@venom/contracts";
import { rowCounts, rowTone, type ExploreRow, type ExploreTab } from "../explore-view.ts";
import { canHand, type JobActivity } from "../jobs-view.ts";
import { button } from "../ui.ts";
import { useCounted } from "../use-counted.ts";
import { ExplorePanel } from "./ExplorePanel.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import type { InsideOrigin } from "./InsideCore.tsx";
import { UnderstoodCard, type PanelSize } from "./UnderstoodCard.tsx";

export interface JobWriteProps {
  readonly desc: string;
  readonly onDesc: (text: string) => void;
  readonly rows: readonly ExploreRow[];
  readonly entry: string;
  readonly onEntry: (text: string) => void;
  readonly tab: ExploreTab;
  readonly onTab: (tab: ExploreTab) => void;
  readonly web: boolean;
  readonly onWeb: (on: boolean) => void;
  readonly searches: number;
  readonly onExplore: () => void;
  readonly onRemove: (id: string) => void;
  readonly activity: readonly JobActivity[];
  readonly understanding: Comprehension | null;
  readonly thinking: boolean;
  readonly trouble: string | null;
  readonly panel: PanelSize;
  readonly onPanel: (size: PanelSize) => void;
  readonly onAsk: (text: string) => void;
  readonly onRetry: () => void;
  readonly onInside: (origin: InsideOrigin) => void;
  readonly onBack: () => void;
  readonly onSave: () => void;
}

const sparks = [
  { left: "22%", bottom: "8%", delay: "0s" },
  { left: "41%", bottom: "14%", delay: "-3s" },
  { left: "55%", bottom: "4%", delay: "-6s" },
  { left: "68%", bottom: "20%", delay: "-1.5s" },
  { left: "83%", bottom: "10%", delay: "-4.5s" },
  { left: "33%", bottom: "30%", delay: "-7.5s" },
] as const;

function Badge({ icon, gold = false, size = "h-9 w-9" }: { readonly icon: IconName; readonly gold?: boolean; readonly size?: string }) {
  return (
    <span className={`${gold ? "glossy-amber" : "glossy"} grid ${size} shrink-0 place-items-center rounded-full`} aria-hidden="true">
      <Icon name={icon} className="h-[45%] w-[45%]" />
    </span>
  );
}

function Panel({ label, icon, tone = "neon", children, aside }: { readonly label: string; readonly icon: IconName; readonly tone?: "neon" | "gold"; readonly children: ReactNode; readonly aside?: ReactNode }) {
  return (
    <section aria-label={label} className={tone === "gold" ? "holo-edge holo-edge-gold" : "holo-edge"}>
      <div className="holo-cut px-5 py-[18px]">
        <div className="mb-3.5 flex items-center gap-3">
          <Badge icon={icon} gold={tone === "gold"} />
          <h3 className={`holo-label min-w-0 flex-1 text-[15px] ${tone === "gold" ? "holo-gold" : "holo-neon"}`}>{label}</h3>
          {aside}
        </div>
        {children}
      </div>
    </section>
  );
}

function Core({ percent, busy, ready, rows, onInside }: { readonly percent: number; readonly busy: boolean; readonly ready: boolean; readonly rows: readonly ExploreRow[]; readonly onInside: (origin: InsideOrigin) => void }) {
  const track = 2 * Math.PI * 104;
  const band = 2 * Math.PI * 124;
  const tones = rows.flatMap((row) => (row.state === "ready" && row.source !== null && row.source.kind !== "search" ? [rowTone(row)] : [])).slice(0, 8);
  const share = tones.length === 0 ? 0 : band / tones.length;
  const enter = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onInside({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };
  return (
    <button type="button" disabled={!ready} onClick={enter} title={ready ? "Step inside VENOM" : "Write the job first"} aria-label={`${percent} percent understood. Step inside VENOM`} className="inside-core relative aspect-square w-[320px] max-w-full">
      <div className="holo-breathe absolute inset-[10%] rounded-full bg-[radial-gradient(circle,var(--holo-core),transparent_70%)]" />
      <div className={`holo-beam absolute inset-[4%] rounded-full ${busy ? "holo-spin-fast" : "holo-spin"}`} />
      <svg viewBox="0 0 360 360" className="holo-spin absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="core-halo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--tone-venom)" />
            <stop offset="0.2" stopColor="var(--tone-teal)" />
            <stop offset="0.4" stopColor="var(--tone-page)" />
            <stop offset="0.6" stopColor="var(--tone-skill)" />
            <stop offset="0.8" stopColor="var(--tone-video)" />
            <stop offset="1" stopColor="var(--tone-folder)" />
          </linearGradient>
          <linearGradient id="core-halo-back" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--tone-venom)" />
            <stop offset="0.2" stopColor="var(--tone-teal)" />
            <stop offset="0.4" stopColor="var(--tone-page)" />
            <stop offset="0.6" stopColor="var(--tone-skill)" />
            <stop offset="0.8" stopColor="var(--tone-video)" />
            <stop offset="1" stopColor="var(--tone-folder)" />
          </linearGradient>
        </defs>
        <circle cx="180" cy="180" r="172" fill="none" stroke="url(#core-halo)" strokeWidth="9" opacity="0.18" className="ux-halo-glow" />
        <circle cx="180" cy="180" r="172" fill="none" stroke="url(#core-halo)" strokeWidth="3.5" className="ux-halo" />
      </svg>
      <svg viewBox="0 0 360 360" className="holo-spin-back absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="180" cy="180" r="150" fill="none" stroke="url(#core-halo-back)" strokeWidth="2.5" opacity="0.85" className="ux-halo" />
        {tones.map((tone, index) => {
          const turn = (index / Math.max(1, tones.length)) * 2 * Math.PI;
          return <circle key={`${tone}:${index}`} cx={180 + 150 * Math.cos(turn)} cy={180 + 150 * Math.sin(turn)} r="5" fill={`var(--tone-${tone})`} className="ux-bead" />;
        })}
      </svg>
      <svg viewBox="0 0 360 360" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id="core-arc" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--tone-venom)" />
            <stop offset="0.55" stopColor="var(--tone-teal)" />
            <stop offset="1" stopColor="var(--tone-page)" />
          </linearGradient>
        </defs>
        <g strokeWidth="5" strokeLinecap="round" fill="none" transform="rotate(-90 180 180)">
          {tones.map((tone, index) => (
            <circle key={`${tone}:${index}`} cx="180" cy="180" r="124" stroke={`var(--tone-${tone})`} strokeDasharray={`${Math.max(6, share - 10)} ${band}`} strokeDashoffset={-index * share} />
          ))}
        </g>
        <circle cx="180" cy="180" r="104" fill="none" stroke="var(--holo-line)" strokeWidth="12" />
        <circle cx="180" cy="180" r="104" fill="none" stroke="url(#core-arc)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(track * percent) / 100} ${track}`} transform="rotate(-90 180 180)" className="holo-arc" style={{ filter: "drop-shadow(0 0 8px var(--tone-teal))" }} />
        {tones.map((tone, index) => {
          const turn = (index / Math.max(1, tones.length)) * 2 * Math.PI - Math.PI / 2;
          const path = `M${180 + 176 * Math.cos(turn)} ${180 + 176 * Math.sin(turn)} L180 180`;
          return (
            <circle key={`${tone}:${index}:spark`} r="3.5" fill={`var(--tone-${tone})`} style={{ filter: `drop-shadow(0 0 6px var(--tone-${tone}))` }}>
              <animateMotion path={path} dur={`${2.4 + index * 0.35}s`} repeatCount="indefinite" keyPoints="0;0.62" keyTimes="0;1" calcMode="linear" />
            </circle>
          );
        })}
      </svg>
      <span className="ux-orb absolute inset-[27%]">
        <span className="relative z-[1] flex flex-col items-center">
          <span className="text-[46px] leading-none font-black italic tabular-nums">{percent}%</span>
          <span className="mt-1 font-mono text-[10.5px] font-extrabold tracking-[0.24em] uppercase">Understood</span>
        </span>
      </span>
    </button>
  );
}

function Stat({ icon, value, label, gold = false }: { readonly icon: IconName; readonly value: string; readonly label: string; readonly gold?: boolean }) {
  return (
    <div className="holo-edge">
      <div className="holo-cut flex flex-col items-center gap-1 px-2 py-3.5 text-center">
        <Badge icon={icon} gold={gold} size="h-8 w-8" />
        <span className={`text-[24px] font-extrabold tabular-nums ${gold ? "holo-gold" : "text-ink"}`}>{value}</span>
        <span className="holo-label text-[12px] text-ink-muted">{label}</span>
      </div>
    </div>
  );
}

function Live({ activity }: { readonly activity: readonly JobActivity[] }) {
  return (
    <section aria-label="What VENOM is doing" className="holo-edge">
      <div className="holo-cut relative overflow-hidden px-[22px] py-4">
        <div className="relative flex flex-wrap items-center justify-between gap-2.5">
          <h3 className="holo-label holo-neon flex items-center gap-3 text-[15px]">
            <Badge icon="pulse" />
            Live · What VENOM is doing
          </h3>
          <span className="holo-pill">On this computer · Nothing saved</span>
        </div>
        <ol className="relative mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4" aria-live="polite">
          {activity.length === 0 && <li className="col-span-full text-[14px] text-ink-muted">Waiting for a job. Write it, then point VENOM at your files.</li>}
          {activity.map((item) => (
            <li key={item.key} className="holo-rise flex gap-2.5">
              {item.state === "done" && <Badge icon="check" size="h-6 w-6" />}
              {item.state === "now" && <span className="animate-pulse motion-reduce:animate-none"><Badge icon="hourglass" gold size="h-6 w-6" /></span>}
              {item.state === "trouble" && <Badge icon="warning" gold size="h-6 w-6" />}
              <span className="flex min-w-0 flex-col">
                <span className="font-mono text-[12px] text-ink-muted">{item.at}</span>
                <span className="text-[14px] text-ink">{item.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function JobWrite(props: JobWriteProps) {
  const { desc, onDesc, rows, entry, onEntry, tab, onTab, web, onWeb, searches, onExplore, onRemove, activity, understanding, thinking, trouble, panel, onPanel, onAsk, onRetry, onInside, onBack, onSave } = props;
  const counts = rowCounts(rows);
  const busy = rows.some((row) => row.state === "working");
  const percent = useCounted(understanding?.sure ?? 0);

  return (
    <section aria-label="Place a job" className="holo relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto rounded-panel">
      <div className="relative flex-1">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="holo-aurora absolute -inset-[20%]" />
        <div className="holo-grid absolute inset-0" />
        {sparks.map((spark) => (
          <span key={spark.left} className="holo-float absolute h-[3px] w-[3px] rounded-full" style={{ left: spark.left, bottom: spark.bottom, animationDelay: spark.delay }} />
        ))}
      </div>

      <div className="relative flex flex-col gap-[22px] px-7 pt-6 pb-7">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Badge icon="list" size="h-[52px] w-[52px]" />
            <div className="flex flex-col">
              <span className="holo-label holo-neon text-[11px] tracking-[0.3em]">VENOM · Jobs · New</span>
              <h2 className="text-[32px] leading-tight font-extrabold text-ink italic">
                Place a <span className="holo-shine">job</span>
              </h2>
              <p className="text-[14px] text-ink-muted">Tell VENOM the job, give it everything to explore, and watch it understand.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={onBack} className={button.secondary}>
              <Icon name="back" className="h-4 w-4" />
              Back
            </button>
            <button type="button" disabled={!canHand(desc)} onClick={onSave} className={button.primary}>
              <Icon name="send" className="h-4 w-4" />
              Hand it to VENOM
            </button>
          </div>
        </header>

        <div className="flex flex-wrap items-start gap-[22px]">
          <div className="flex max-w-[420px] min-w-0 flex-[1_1_330px] flex-col gap-[18px]">
            <Panel label="01 · The job" icon="prompt">
              <div className="flex items-start gap-3.5">
                <span className="holo-field grid h-16 w-16 shrink-0 place-items-center rounded-[12px]" aria-hidden="true">
                  <Icon name="file" className="holo-neon h-[30px] w-[30px]" />
                </span>
                <label className="sr-only" htmlFor="job-desc">
                  The job
                </label>
                <textarea id="job-desc" rows={4} value={desc} onChange={(event) => onDesc(event.target.value)} placeholder="What should VENOM do?" className="min-w-0 flex-1 resize-none bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-muted" />
              </div>
            </Panel>

            <Panel label="02 · Explore" icon="compass" aside={rows.length > 0 ? <span className="font-mono text-[11px] tracking-[0.14em] text-ink-muted uppercase">{counts.sources} {counts.sources === 1 ? "source" : "sources"}</span> : undefined}>
              <ExplorePanel rows={rows} entry={entry} tab={tab} web={web} searches={searches} ready={canHand(desc)} onEntry={onEntry} onExplore={onExplore} onTab={onTab} onWeb={onWeb} onRemove={onRemove} />
            </Panel>
          </div>

          <div className="flex min-w-0 flex-[1_1_300px] flex-col items-center gap-4">
            <Core percent={percent} busy={busy || thinking} ready={canHand(desc)} rows={rows} onInside={onInside} />
            <span className={`holo-pill ${canHand(desc) ? "inside-bob" : "opacity-60"}`}>
              <Icon name={canHand(desc) ? "arrow" : "prompt"} className="h-3.5 w-3.5" />
              {canHand(desc) ? "Click the core to step inside" : "Write the job, then step inside"}
            </span>
            <div className="grid w-full max-w-[360px] grid-cols-3 gap-3">
              <Stat icon="compass" value={String(counts.sources)} label={counts.sources === 1 ? "Source" : "Sources"} />
              <Stat icon="eye" value={`${counts.ready}/${counts.sources}`} label="Ready" />
              <Stat icon="warning" value={String(counts.trouble)} label="Couldn't" gold />
            </div>
            <svg viewBox="0 0 400 34" className="h-[34px] w-full max-w-[360px]" aria-hidden="true">
              <path className="holo-flow" d="M0 17 Q 50 2 100 17 T 200 17 T 300 17 T 400 17" fill="none" stroke="var(--holo-neon)" strokeWidth="1.5" strokeDasharray="6 10" />
            </svg>
          </div>

          {panel === "small" && canHand(desc) && (
            <div className="flex max-w-[500px] min-w-0 flex-[1_1_380px] flex-col gap-[18px]">
              <UnderstoodCard understanding={understanding} thinking={thinking} trouble={trouble} rows={rows} onAsk={onAsk} onRetry={onRetry} onSize={onPanel} />
            </div>
          )}
        </div>

        <Live activity={activity} />
      </div>
      </div>
    </section>
  );
}
