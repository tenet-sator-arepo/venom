import type { MouseEvent, ReactNode } from "react";
import type { FindResult, FoundFile } from "../../../shared/bridge.ts";
import { bytesWords, canHand, understoodPercent, type JobActivity, type ReadCard } from "../jobs-view.ts";
import { button } from "../ui.ts";
import { Icon, type IconName } from "./Icon.tsx";
import type { InsideOrigin } from "./InsideCore.tsx";

export interface JobWriteProps {
  readonly desc: string;
  readonly onDesc: (text: string) => void;
  readonly folder: string;
  readonly onFolder: (text: string) => void;
  readonly finding: boolean;
  readonly found: FindResult | null;
  readonly reading: boolean;
  readonly cards: readonly ReadCard[];
  readonly activity: readonly JobActivity[];
  readonly sure: number | null;
  readonly thinking: boolean;
  readonly onInside: (origin: InsideOrigin) => void;
  readonly onFind: () => void;
  readonly onRead: (file: FoundFile) => void;
  readonly onReadAll: () => void;
  readonly onBack: () => void;
  readonly onSave: () => void;
}

const kindIcon: Record<FoundFile["kind"], IconName> = {
  image: "screen",
  video: "play",
  doc: "file",
  other: "file",
};

const kindBadge: Record<FoundFile["kind"], string> = {
  image: "holo-badge-image",
  video: "holo-badge-video",
  doc: "holo-badge-doc",
  other: "holo-badge-other",
};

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

function Core({ percent, busy, ready, onInside }: { readonly percent: number; readonly busy: boolean; readonly ready: boolean; readonly onInside: (origin: InsideOrigin) => void }) {
  const track = 2 * Math.PI * 104;
  const enter = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onInside({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };
  return (
    <button type="button" disabled={!ready} onClick={enter} title={ready ? "Step inside VENOM" : "Write the job first"} aria-label={`${percent} percent understood. Step inside VENOM`} className="inside-core relative aspect-square w-[300px] max-w-full">
      <div className="holo-breathe absolute inset-[14%] rounded-full bg-[radial-gradient(circle,var(--holo-core),transparent_70%)]" />
      <div className={`holo-beam absolute inset-[4%] rounded-full ${busy ? "holo-spin-fast" : "holo-spin"}`} />
      <svg viewBox="0 0 360 360" className="holo-spin absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="180" cy="180" r="172" fill="none" stroke="var(--holo-line)" strokeWidth="1" />
        <circle cx="180" cy="180" r="172" fill="none" stroke="var(--holo-neon)" strokeWidth="10" strokeDasharray="2 9" opacity="0.7" />
        <path d="M180 8 A172 172 0 0 1 352 180" fill="none" stroke="var(--holo-neon)" strokeWidth="3" />
      </svg>
      <svg viewBox="0 0 360 360" className="holo-spin-back absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="180" cy="180" r="144" fill="none" stroke="var(--holo-neon)" strokeWidth="1.5" strokeDasharray="70 24 8 24" opacity="0.55" />
      </svg>
      <div className="holo-spin-back absolute inset-0" aria-hidden="true">
        <span className="holo-orbit absolute top-[-5px] left-1/2 -ml-[5px] h-2.5 w-2.5 rounded-full" />
      </div>
      <svg viewBox="0 0 360 360" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="180" cy="180" r="104" fill="none" stroke="var(--holo-line)" strokeWidth="14" />
        <circle
          cx="180"
          cy="180"
          r="104"
          fill="none"
          stroke="var(--holo-neon)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${(track * percent) / 100} ${track}`}
          transform="rotate(-90 180 180)"
          className="holo-arc"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[54px] leading-none font-extrabold text-ink italic tabular-nums">{percent}%</span>
        <span className="holo-label holo-neon mt-1.5 text-[16px]">Understood</span>
      </div>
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

function Files({ found, reading, onRead, onReadAll }: { readonly found: FindResult; readonly reading: boolean; readonly onRead: (file: FoundFile) => void; readonly onReadAll: () => void }) {
  if (!found.ok) {
    return (
      <p className="holo-gold mt-3 flex items-start gap-2 text-[13.5px]">
        <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
        {found.reason}
      </p>
    );
  }
  if (found.files.length === 0) {
    return <p className="mt-3 text-[13.5px] text-ink-muted">VENOM looked, but found no files there.</p>;
  }
  return (
    <>
      <div className="mt-3 flex items-center gap-2 font-mono text-[12px] text-ink-muted">
        <Icon name="lock" className="holo-neon h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate" title={found.folder}>
          LOCKED ON · {found.folder}
        </span>
        <button type="button" disabled={reading} onClick={onReadAll} className="holo-chip">
          <Icon name="eye" className="h-3.5 w-3.5" />
          Read all
        </button>
      </div>
      <ul className="mt-2.5 flex max-h-[280px] flex-col gap-2 overflow-y-auto pr-1">
        {found.files.map((file) => (
          <li key={file.path} className="holo-field flex items-center gap-3 rounded-[10px] px-3 py-2.5">
            <span className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[8px] text-white ${kindBadge[file.kind]}`} aria-hidden="true">
              {file.kind === "doc" ? <span className="text-[10px] font-bold">{file.name.split(".").pop()?.slice(0, 4).toUpperCase() ?? "DOC"}</span> : <Icon name={kindIcon[file.kind]} className="h-[17px] w-[17px]" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-semibold text-ink">{file.name}</span>
              <span className="font-mono text-[11px] text-ink-muted">{bytesWords(file.bytes)}</span>
            </span>
            <button type="button" disabled={reading} onClick={() => onRead(file)} className="holo-chip">
              Read
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Understood({ cards }: { readonly cards: readonly ReadCard[] }) {
  if (cards.length === 0) {
    return <p className="text-[14px] leading-relaxed text-ink-muted">Find your files and hit Read. What VENOM takes in shows up here.</p>;
  }
  return (
    <ul className="flex max-h-[420px] flex-col gap-3 overflow-y-auto pr-1">
      {cards.map((card) => (
        <li key={card.key} className="holo-rise holo-field rounded-[12px] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Icon name={card.result.ok ? kindIcon[card.result.sense.kind] : "warning"} className={`h-4 w-4 shrink-0 ${card.result.ok ? "holo-neon" : "holo-gold"}`} />
            <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">{card.name}</span>
            <span className={`holo-label text-[11px] ${card.result.ok ? "holo-neon" : "holo-gold"}`}>{card.result.ok ? "Understood" : "Couldn't read"}</span>
          </div>
          {card.result.ok ? (
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink">
              <span className="holo-neon">{card.result.sense.parts}.</span> {card.result.sense.snippet}
            </p>
          ) : (
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink-muted">{card.result.reason}</p>
          )}
        </li>
      ))}
    </ul>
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
  const { desc, onDesc, folder, onFolder, finding, found, reading, cards, activity, sure, thinking, onInside, onFind, onRead, onReadAll, onBack, onSave } = props;
  const files = found !== null && found.ok ? found.files.length : 0;
  const understood = cards.filter((card) => card.result.ok).length;
  const percent = sure ?? understoodPercent(files, cards);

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
              <p className="text-[14px] text-ink-muted">Tell VENOM the job, point it at your files, and watch it understand.</p>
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

            <Panel label="02 · Point at your files" icon="search">
              <div className="rounded-[12px] border-[1.5px] border-dashed border-[var(--holo-line)] p-3.5">
                <p className="mb-2.5 flex items-center gap-2.5 text-[13px] text-ink-muted">
                  <Icon name="cloud" className="holo-neon h-[20px] w-[20px] shrink-0" />
                  Tell VENOM the folder, in your own words
                </p>
                <div className="flex gap-2.5">
                  <label className="sr-only" htmlFor="job-folder">
                    Folder
                  </label>
                  <input
                    id="job-folder"
                    value={folder}
                    onChange={(event) => onFolder(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        onFind();
                      }
                    }}
                    className="holo-field h-[46px] min-w-0 flex-1 rounded-[10px] px-3 text-[14px] text-ink outline-none placeholder:text-ink-muted"
                  />
                  <button type="button" disabled={folder.trim() === "" || finding} onClick={onFind} className={`${button.primary} h-[46px] shrink-0`}>
                    <Icon name="search" className="h-4 w-4" />
                    {finding ? "Looking" : "Find"}
                  </button>
                </div>
              </div>
              {found !== null && !finding && <Files found={found} reading={reading} onRead={onRead} onReadAll={onReadAll} />}
              <p className="mt-3 flex gap-2 text-[12px] leading-normal text-ink-muted">
                <Icon name="shield" className="holo-neon h-4 w-4 shrink-0" />
                Seeing is not saving. VENOM reads your files on this computer and keeps only what the job needs.
              </p>
            </Panel>
          </div>

          <div className="flex min-w-0 flex-[1_1_300px] flex-col items-center gap-4">
            <Core percent={percent} busy={finding || reading || thinking} ready={canHand(desc)} onInside={onInside} />
            <span className={`holo-pill ${canHand(desc) ? "inside-bob" : "opacity-60"}`}>
              <Icon name={canHand(desc) ? "arrow" : "prompt"} className="h-3.5 w-3.5" />
              {canHand(desc) ? "Click the core to step inside" : "Write the job, then step inside"}
            </span>
            <div className="grid w-full max-w-[360px] grid-cols-3 gap-3">
              <Stat icon="search" value={String(files)} label={files === 1 ? "File found" : "Files found"} />
              <Stat icon="eye" value={`${understood}/${files}`} label="Read" />
              <Stat icon="warning" value={String(cards.length - understood)} label="Couldn't read" gold />
            </div>
            <svg viewBox="0 0 400 34" className="h-[34px] w-full max-w-[360px]" aria-hidden="true">
              <path className="holo-flow" d="M0 17 Q 50 2 100 17 T 200 17 T 300 17 T 400 17" fill="none" stroke="var(--holo-neon)" strokeWidth="1.5" strokeDasharray="6 10" />
            </svg>
          </div>

          <div className="flex max-w-[500px] min-w-0 flex-[1_1_380px] flex-col gap-[18px]">
            <Panel
              label="03 · What VENOM understood"
              icon="eye"
              aside={
                understood > 0 && understood === files ? (
                  <span className="holo-pill">
                    <Icon name="check" className="h-3.5 w-3.5" />
                    Read whole
                  </span>
                ) : undefined
              }
            >
              <Understood cards={cards} />
            </Panel>
          </div>
        </div>

        <Live activity={activity} />
      </div>
      </div>
    </section>
  );
}
