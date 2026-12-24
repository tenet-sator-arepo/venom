import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Comprehension, Skill } from "@venom/contracts";
import type { ExploredSource } from "../../../shared/bridge.ts";
import { momentPlace, orbits, rowTone, skillsInUse, sourceFor, stepsOfMoment, stepTags, toneOf, type ExploreRow, type Orbit, type Tone } from "../explore-view.ts";
import type { TalkLine } from "../jobs-view.ts";
import { button } from "../ui.ts";
import { useCounted } from "../use-counted.ts";
import { KindMark } from "./ExplorePanel.tsx";
import { Icon } from "./Icon.tsx";
import { WindowControls } from "./WindowControls.tsx";

export type TalkMode = "ask" | "add";

export interface InsideOrigin {
  readonly x: number;
  readonly y: number;
}

export interface InsideCoreProps {
  readonly origin: InsideOrigin;
  readonly understanding: Comprehension | null;
  readonly thinking: boolean;
  readonly trouble: string | null;
  readonly rows: readonly ExploreRow[];
  readonly skills: readonly Skill[];
  readonly talk: readonly TalkLine[];
  readonly onSend: (text: string, mode: TalkMode) => void;
  readonly onAnswer: (question: string, choice: string) => void;
  readonly onRetry: () => void;
  readonly onMinimize: () => void;
  readonly onClose: () => void;
}

type LeftTab = "plan" | "sources" | "skills";
type RightTab = "source" | "talk";

const leaveMs = 420;

const placesAround: readonly (readonly [number, number])[] = [
  [18, 4],
  [82, 4],
  [82, 89],
  [18, 89],
  [50, 97],
  [18, 12],
  [82, 12],
];

function besideCore(x: number, y: number): CSSProperties {
  const top = y < 10 ? `max(26px, ${y}%)` : y < 50 ? `max(76px, ${y}%)` : y > 93 ? `min(100% - 26px, ${y}%)` : `min(100% - 76px, ${y}%)`;
  return x === 50 ? { left: "50%", top, translate: "-50% -50%" } : x < 50 ? { left: 0, top, translate: "0 -50%" } : { right: 0, top, translate: "0 -50%" };
}

const placeholders: Record<TalkMode, string> = {
  ask: "Ask VENOM about the job or this source",
  add: "Tell VENOM what to add to the job",
};

const laneTones: readonly Tone[] = ["video", "page", "skill", "folder"];

function Gauge({ label, value, tone }: { readonly label: string; readonly value: number; readonly tone: Tone }) {
  return (
    <div className={`tone-${tone} grid grid-cols-[92px_1fr_40px] items-center gap-2.5 text-[13.5px] text-ink`}>
      <span>{label}</span>
      <span className="ux-gauge" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${value}%` }} />
      </span>
      <b className="text-right font-mono text-[12px]">{value}%</b>
    </div>
  );
}

function SkillCard({ skill }: { readonly skill: Skill }) {
  return (
    <div className="ux-skill flex items-center gap-3 p-3">
      <span className="ux-brain" aria-hidden="true">
        <Icon name="sparkle" className="h-5 w-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-extrabold text-ink">{skill.name}</span>
        <span className="font-mono text-[11.5px] tracking-[0.08em] text-ink-muted uppercase">
          V{skill.version} · {skill.steps.length} steps · {skill.tricks.length} tricks
        </span>
      </span>
      <span className="ux-tag tone-skill">in use</span>
    </div>
  );
}

function Plan({ understanding, rows, skills }: { readonly understanding: Comprehension; readonly rows: readonly ExploreRow[]; readonly skills: readonly Skill[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="ux-hand px-3.5 py-3">
        <span className="holo-neon relative z-[1] font-mono text-[11px] tracking-[0.2em] uppercase">→ I hand you</span>
        <p className="relative z-[1] mt-1 text-[15.5px] text-ink">{understanding.deliverable}</p>
      </div>
      <ol className="relative flex flex-col gap-1" aria-label="My plan">
        <span className="ux-line" aria-hidden="true" />
        {understanding.steps.map((step, index) => {
          const tags = stepTags(understanding, rows, index + 1);
          const tone = tags[0]?.tone ?? "venom";
          return (
            <li key={`${index}:${step}`} className={`tone-${tone} ${tags.length > 0 ? "ux-step-lit" : ""} grid grid-cols-[30px_1fr] gap-3 py-1.5`}>
              <span className="ux-step-dot">{tags.length > 0 ? <Icon name="check" className="h-3.5 w-3.5" /> : index + 1}</span>
              <span className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[14.5px] leading-snug text-ink">{step}</span>
                {tags.length > 0 && (
                  <span className="flex flex-wrap gap-1.5">
                    {tags.map((tag) => (
                      <span key={tag.label} className={`ux-tag tone-${tag.tone}`}>
                        {tag.label}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {understanding.sureness !== null && (
        <div className="flex flex-col gap-2 border-t border-[var(--holo-line)] pt-3">
          <span className="holo-neon font-mono text-[11px] tracking-[0.22em] uppercase">How sure I am</span>
          <Gauge label="The job" value={understanding.sureness.job} tone="venom" />
          <Gauge label="The sources" value={understanding.sureness.sources} tone="page" />
          <Gauge label="The steps" value={understanding.sureness.steps} tone="folder" />
        </div>
      )}
      {understanding.missing.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-[var(--holo-line)] pt-3">
          <span className="holo-gold font-mono text-[11px] tracking-[0.22em] uppercase">What holds me back</span>
          {understanding.missing.map((lack) => (
            <p key={lack} className="text-[14px] leading-snug text-ink">
              {lack}
            </p>
          ))}
        </div>
      )}
      {skills.map((skill) => (
        <SkillCard key={skill.id} skill={skill} />
      ))}
    </div>
  );
}

function Sources({ understanding, rows, onPick }: { readonly understanding: Comprehension; readonly rows: readonly ExploreRow[]; readonly onPick: (key: string) => void }) {
  const ready = rows.filter((row) => row.state === "ready" && row.source !== null && row.source.kind !== "search");
  const extra = understanding.files.filter((file) => sourceFor(rows, file.name) === null);
  return (
    <ul className="flex flex-col gap-2">
      {ready.map((row) => (
        <li key={row.id}>
          <button type="button" onClick={() => onPick(row.source?.key ?? "")} className={`ux-row tone-${rowTone(row)} w-full text-left`}>
            <KindMark tone={rowTone(row)} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[14.5px] font-bold text-ink">{row.source?.title}</span>
              <span className="truncate text-[12.5px] text-ink-muted">{row.source?.detail}</span>
            </span>
          </button>
        </li>
      ))}
      {extra.map((file) => (
        <li key={file.name} className="ux-row tone-file">
          <KindMark tone="file" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-[14.5px] font-bold text-ink">{file.name}</span>
            <span className="line-clamp-2 text-[12.5px] text-ink-muted">{file.about}</span>
          </span>
        </li>
      ))}
      {ready.length + extra.length === 0 && <li className="text-[14px] text-ink-muted">Nothing explored yet. Paste a link, a path or words in Explore.</li>}
    </ul>
  );
}

function Skills({ skills }: { readonly skills: readonly Skill[] }) {
  if (skills.length === 0) {
    return <p className="text-[14px] leading-relaxed text-ink-muted">No skill from these sources yet. VENOM learns one each time it watches a new video.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {skills.map((skill) => (
        <div key={skill.id} className="flex flex-col gap-2">
          <SkillCard skill={skill} />
          <ol className="flex flex-col gap-1 pl-2 text-[13.5px] text-ink">
            {skill.steps.map((step, index) => (
              <li key={`${index}:${step}`} className="flex gap-2.5">
                <span className="font-mono text-[12px] text-[var(--tone-skill)]">{String(index + 1).padStart(2, "0")}</span>
                {step}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function Stage({ understanding, thinking, orbiting, picked, onPick, stats, onAnswer }: { readonly understanding: Comprehension | null; readonly thinking: boolean; readonly orbiting: readonly Orbit[]; readonly picked: string | null; readonly onPick: (key: string) => void; readonly stats: readonly (readonly [string, string])[]; readonly onAnswer: (question: string, choice: string) => void }) {
  const sure = useCounted(understanding?.sure ?? 0);
  const arc = 2 * Math.PI * 150;
  const band = 2 * Math.PI * 166;
  const share = orbiting.length === 0 ? 0 : band / orbiting.length;
  const open = understanding?.open[0];
  return (
    <div className="relative flex min-h-[560px] min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <svg viewBox="0 0 600 600" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="ux-arc" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="var(--tone-venom)" />
              <stop offset="0.5" stopColor="var(--tone-teal)" />
              <stop offset="1" stopColor="var(--tone-page)" />
            </linearGradient>
            <linearGradient id="ux-halo" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="var(--tone-venom)" />
              <stop offset="0.2" stopColor="var(--tone-teal)" />
              <stop offset="0.4" stopColor="var(--tone-page)" />
              <stop offset="0.6" stopColor="var(--tone-skill)" />
              <stop offset="0.8" stopColor="var(--tone-video)" />
              <stop offset="1" stopColor="var(--tone-folder)" />
            </linearGradient>
            <linearGradient id="ux-halo-back" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--tone-venom)" />
              <stop offset="0.2" stopColor="var(--tone-teal)" />
              <stop offset="0.4" stopColor="var(--tone-page)" />
              <stop offset="0.6" stopColor="var(--tone-skill)" />
              <stop offset="0.8" stopColor="var(--tone-video)" />
              <stop offset="1" stopColor="var(--tone-folder)" />
            </linearGradient>
            <radialGradient id="ux-fog">
              <stop offset="0" stopColor="var(--holo-neon)" stopOpacity="0.22" />
              <stop offset="1" stopColor="var(--holo-neon)" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="300" cy="300" r="300" fill="url(#ux-fog)" />
          <g className="ux-ring">
            <circle cx="300" cy="300" r="214" fill="none" stroke="url(#ux-halo)" strokeWidth="10" opacity="0.16" className="ux-halo-glow" />
            <circle cx="300" cy="300" r="214" fill="none" stroke="url(#ux-halo)" strokeWidth="3" className="ux-halo" />
            <circle cx="514" cy="300" r="4" fill="var(--tone-page)" />
            <circle cx="86" cy="300" r="3" fill="var(--tone-skill)" />
          </g>
          <g className="ux-ring-back">
            <circle cx="300" cy="300" r="190" fill="none" stroke="url(#ux-halo-back)" strokeWidth="2.5" opacity="0.9" className="ux-halo" />
            <circle cx="300" cy="110" r="4" fill="var(--tone-video)" />
            <circle cx="300" cy="490" r="3.5" fill="var(--tone-folder)" />
          </g>
          <circle cx="300" cy="300" r="150" fill="none" stroke="var(--holo-line)" strokeWidth="10" />
          <circle cx="300" cy="300" r="150" fill="none" stroke="url(#ux-arc)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(arc * sure) / 100} ${arc}`} transform="rotate(-90 300 300)" style={{ transition: "stroke-dasharray 1s cubic-bezier(0.2,0,0,1)" }} />
          <g strokeWidth="5" strokeLinecap="round" fill="none" transform="rotate(-90 300 300)">
            {orbiting.map((orbit, index) => (
              <circle key={orbit.key} cx="300" cy="300" r="166" stroke={`var(--tone-${orbit.tone})`} strokeDasharray={`${Math.max(8, share - 14)} ${band}`} strokeDashoffset={-index * share} />
            ))}
          </g>
          {orbiting.map((orbit, index) => {
            const [x, y] = placesAround[index] ?? [50, 50];
            const path = `M${x * 6} ${y * 6} Q${(x * 6 + 300) / 2 + (index % 2 === 0 ? 40 : -40)} ${(y * 6 + 300) / 2} 300 300`;
            return (
              <g key={orbit.key}>
                <path id={`ux-way-${index}`} d={path} fill="none" stroke={`var(--tone-${orbit.tone})`} strokeWidth="1.6" className="ux-flow" />
                <circle r="4.5" fill={`var(--tone-${orbit.tone})`}>
                  <animateMotion dur={`${2.2 + index * 0.4}s`} repeatCount="indefinite">
                    <mpath href={`#ux-way-${index}`} />
                  </animateMotion>
                </circle>
              </g>
            );
          })}
        </svg>
        <div className="absolute top-1/2 left-1/2 aspect-square w-[38%] -translate-x-1/2 -translate-y-1/2">
          <span className="ux-orb holo-breathe absolute inset-[8%]" role="img" aria-label={thinking ? "VENOM is thinking" : `${sure} percent understood`}>
            <span className="relative z-[1] flex flex-col items-center">
              {thinking && understanding === null ? (
                <span className="flex gap-1.5">
                  {[0, 1, 2].map((dot) => (
                    <span key={dot} className="inside-think h-3 w-3 rounded-full bg-[#03140a]" style={{ animationDelay: `${dot * 0.18}s` }} />
                  ))}
                </span>
              ) : (
                <span className="text-[56px] leading-none font-black italic tabular-nums">{sure}%</span>
              )}
              <span className="mt-1.5 font-mono text-[11px] font-extrabold tracking-[0.24em] uppercase">{thinking ? "Thinking" : "Understood"}</span>
            </span>
          </span>
        </div>
        {orbiting.map((orbit, index) => {
          const [x, y] = placesAround[index] ?? [50, 50];
          return (
            <button key={orbit.key} type="button" aria-pressed={picked === orbit.key} onClick={() => onPick(orbit.key)} title={`${orbit.label} · ${orbit.note}`} className={`ux-node tone-${orbit.tone} absolute max-w-[46%]`} style={besideCore(x, y)}>
              <KindMark tone={orbit.tone} round size="" />
              <span className="min-w-0 flex-[2_1_auto] truncate">{orbit.label}</span>
              {orbit.tone !== "page" && <small className="shrink-0 font-mono text-[11px] font-semibold text-ink-muted">{orbit.note}</small>}
            </button>
          );
        })}
        {stats.map(([value, label], index) => (
          <span key={label} className="absolute flex flex-col items-center font-mono text-[10.5px] tracking-[0.16em] text-ink-muted uppercase" style={{ ...(index % 2 === 0 ? { left: 0 } : { right: 0 }), top: index < 2 ? "calc(50% - 76px)" : "calc(50% + 14px)" }}>
            <b className="text-[26px] font-black tracking-normal text-ink italic">{value}</b>
            {label}
          </span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-4 text-[12.5px] text-ink-muted">
        {(["video", "page", "folder", "skill", "venom"] as const).map((tone) => (
          <span key={tone} className={`tone-${tone} flex items-center gap-1.5`}>
            <span className="h-2 w-2 rounded-full bg-[var(--tone)] shadow-[0_0_8px_var(--tone)]" />
            {{ video: "Videos", page: "Web pages", folder: "Folders and files", skill: "Skills", venom: "VENOM" }[tone]}
          </span>
        ))}
      </div>
      {open !== undefined && (
        <div className="ux-ask mx-auto mt-3 flex w-full max-w-[620px] shrink-0 flex-col gap-3 px-4 py-3.5">
          <span className="flex items-center gap-3.5">
            <span className="ux-ask-mark grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[color-mix(in_srgb,var(--tone-folder)_22%,transparent)] text-[20px] font-black text-[var(--tone-folder)]">?</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-mono text-[10.5px] tracking-[0.22em] text-[var(--tone-folder)] uppercase">One answer makes me surer</span>
              <span className="text-[15.5px] font-bold text-ink">{open.question}</span>
            </span>
          </span>
          <span className="flex flex-wrap gap-2">
            {open.choices.map((choice) => (
              <button key={choice} type="button" disabled={thinking} onClick={() => onAnswer(open.question, choice)} className="holo-chip">
                {choice}
              </button>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

function Screen({ source }: { readonly source: ExploredSource }) {
  const marks = source.moments.map((moment) => momentPlace(moment.at, source.length));
  return (
    <div className="ux-screen h-[170px]" aria-hidden="true">
      <div className="absolute inset-x-4 top-4 bottom-11 grid grid-rows-4 gap-1.5">
        {laneTones.map((tone, lane) => (
          <span key={tone} className="relative">
            {marks.map((from, index) => {
              if (from === null || index % laneTones.length !== lane) {
                return null;
              }
              const to = marks.slice(index + 1).find((next) => next !== null) ?? 100;
              return <span key={source.moments[index]?.at} className={`tone-${tone} absolute inset-y-0 rounded-[6px] bg-[var(--tone)] opacity-85`} style={{ left: `${from}%`, width: `${Math.max(4, to - from)}%` }} />;
            })}
          </span>
        ))}
      </div>
      <span className="ux-playhead" />
      <span className="ux-live absolute top-2.5 left-3 flex items-center gap-1.5 rounded-full bg-black/45 px-2 py-1 font-mono text-[10px] tracking-[0.18em] text-white">REPLAYING WHAT I SAW</span>
      <span className="absolute inset-x-3.5 bottom-3.5 h-1.5 rounded-full bg-white/15">
        {marks.map((at, index) => (at === null ? null : <i key={source.moments[index]?.at} className="absolute -top-[5px] h-4 w-1 rounded-[3px] bg-[var(--tone-video)] shadow-[0_0_10px_var(--tone-video)]" style={{ left: `${at}%` }} />))}
      </span>
    </div>
  );
}

function SourceView({ source, understanding }: { readonly source: ExploredSource | null; readonly understanding: Comprehension | null }) {
  if (source === null) {
    return <p className="m-auto max-w-[30ch] text-center text-[14px] text-ink-muted">Explore a video, a page or a folder, then click it on the core to see what I took from it.</p>;
  }
  const tone = toneOf(source.kind);
  const gist = understanding?.files.find((file) => file.name === source.name || source.paths.some((path) => path.split(/[\\/]/u).pop() === file.name));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
      <div className="flex items-center gap-3">
        <KindMark tone={tone} size="h-10 w-10" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[16px] font-extrabold text-ink">{source.title}</span>
          <span className="truncate font-mono text-[11.5px] tracking-[0.08em] text-ink-muted uppercase">{source.detail}</span>
        </span>
      </div>
      {source.kind === "video" && source.moments.length > 0 && <Screen source={source} />}
      {gist !== undefined && <p className="text-[14px] leading-relaxed text-ink">{gist.about}</p>}
      {source.kind === "video" && source.moments.length > 0 && (
        <div className="flex flex-col">
          <span className="holo-neon mb-1 font-mono text-[11px] tracking-[0.22em] uppercase">{source.moments.length} moments I saw</span>
          {source.moments.map((moment) => {
            const steps = stepsOfMoment(understanding, source, moment.at);
            return (
              <div key={`${moment.at}:${moment.seen}`} className={`grid grid-cols-[52px_1fr_auto] items-center gap-2.5 rounded-[12px] px-2 py-2 text-[13.5px] text-ink ${steps.length > 0 ? "ux-moment-lit" : ""}`}>
                <b className="font-mono text-[12.5px] text-[var(--tone-video)]">{moment.at}</b>
                <span>{moment.seen}</span>
                {steps.length > 0 && <span className="ux-tag tone-venom">step {steps.join(", ")}</span>}
              </div>
            );
          })}
        </div>
      )}
      {source.kind === "video" && source.heard !== null && (
        <div className="flex flex-col gap-1.5">
          <span className="holo-neon font-mono text-[11px] tracking-[0.22em] uppercase">What I heard</span>
          <span className="ux-wave flex h-8 items-center gap-[3px]" aria-hidden="true">
            {Array.from({ length: 44 }, (_, index) => (
              <i key={index} style={{ height: `${30 + Math.round(65 * Math.abs(Math.sin(index * 0.9) * Math.cos(index * 0.37)))}%`, animationDelay: `-${((index * 0.13) % 1.1).toFixed(2)}s` }} />
            ))}
          </span>
          <span className="text-[13px] text-ink-muted italic">“{source.heard}”</span>
        </div>
      )}
      {gist !== undefined && gist.points.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-[13.5px] text-ink">
          {gist.points.map((point) => (
            <li key={point} className="flex gap-2">
              <span className={`tone-${tone} text-[var(--tone)]`}>•</span>
              {point}
            </li>
          ))}
        </ul>
      )}
      {source.kind === "folder" && (
        <ul className="flex flex-col gap-1 font-mono text-[12.5px] text-ink-muted">
          {source.paths.map((path) => (
            <li key={path} className="truncate">
              {path.split(/[\\/]/u).pop()}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Exploring({ rows }: { readonly rows: readonly ExploreRow[] }) {
  return (
    <ul className="flex shrink-0 flex-col gap-2" aria-live="polite">
      {rows.map((row) => (
        <li key={row.id} className={`ux-row holo-rise tone-${rowTone(row)} ${row.state === "working" ? "ux-row-working" : ""}`}>
          <KindMark tone={rowTone(row)} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[14.5px] font-bold text-ink">{row.source?.title ?? row.entry}</span>
            {row.state === "working" ? (
              <span className="ux-bar mt-1.5" role="status" aria-label="Exploring">
                <i />
              </span>
            ) : (
              <span className="holo-gold text-[13px] leading-snug">{row.reason ?? "I could not explore this."}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TalkLines({ talk, thinking }: { readonly talk: readonly TalkLine[]; readonly thinking: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [talk.length, thinking]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1" aria-live="polite">
      {talk.length === 0 && !thinking && <p className="m-auto max-w-[30ch] text-center text-[14px] text-ink-muted">Ask me anything about the job, or add what I should keep in mind.</p>}
      {talk.map((line) =>
        line.speaker === "user" ? (
          <div key={line.key} className="holo-rise flex justify-end">
            <span className="inside-me max-w-[80%] rounded-[18px_18px_4px_18px] px-3.5 py-2.5 text-[14px] leading-relaxed text-ink">{line.text}</span>
          </div>
        ) : (
          <div key={line.key} className="holo-rise flex items-end gap-2.5">
            <span className={`${line.local ? "glossy-amber" : "glossy"} grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[12px] font-extrabold`} aria-hidden="true">
              V
            </span>
            <span className={`inside-venom max-w-[82%] rounded-[18px_18px_18px_4px] px-3.5 py-2.5 text-[14px] leading-relaxed ${line.local ? "holo-gold" : "text-ink"}`}>{line.text}</span>
          </div>
        ),
      )}
      {thinking && (
        <div className="flex items-end gap-2.5">
          <span className="glossy grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[12px] font-extrabold" aria-hidden="true">
            V
          </span>
          <span className="inside-venom flex gap-1.5 rounded-[18px_18px_18px_4px] px-4 py-3.5" aria-label="VENOM is thinking">
            {[0, 1, 2].map((dot) => (
              <span key={dot} className="inside-think h-2 w-2 rounded-full bg-[var(--holo-neon)]" style={{ animationDelay: `${dot * 0.18}s` }} />
            ))}
          </span>
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

function Say({ thinking, onSend }: { readonly thinking: boolean; readonly onSend: (text: string, mode: TalkMode) => void }) {
  const [mode, setMode] = useState<TalkMode>("ask");
  const [text, setText] = useState("");
  const send = () => {
    const said = text.trim();
    if (said === "" || thinking) {
      return;
    }
    onSend(said, mode);
    setText("");
  };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex gap-2" role="radiogroup" aria-label="What you are doing">
        {(["ask", "add"] as const).map((each) => (
          <button key={each} type="button" role="radio" aria-checked={mode === each} onClick={() => setMode(each)} className={`inside-mode ${mode === each ? "inside-mode-on" : ""}`}>
            <Icon name={each === "ask" ? "chat" : "plus"} className="h-3.5 w-3.5" />
            {each === "ask" ? "Ask" : "Add to understanding"}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <label htmlFor="inside-say" className="sr-only">
          {placeholders[mode]}
        </label>
        <input
          id="inside-say"
          value={text}
          maxLength={mode === "add" ? 600 : 2000}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              send();
            }
          }}
          placeholder={placeholders[mode]}
          className="holo-field h-12 min-w-0 flex-1 rounded-full px-[18px] text-[14px] text-ink outline-none placeholder:text-ink-muted focus:border-[var(--holo-neon)]"
        />
        <button type="button" aria-label="Send" disabled={text.trim() === "" || thinking} onClick={send} className="glossy grid h-12 w-12 shrink-0 place-items-center rounded-full transition-[filter,transform] duration-200 ease-ui hover:brightness-110 active:scale-95 disabled:opacity-45">
          <Icon name="send" className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}

export function InsideCore({ origin, understanding, thinking, trouble, rows, skills, talk, onSend, onAnswer, onRetry, onMinimize, onClose }: InsideCoreProps) {
  const [leaving, setLeaving] = useState(false);
  const [left, setLeft] = useState<LeftTab>("plan");
  const [right, setRight] = useState<RightTab>("source");
  const ready = rows.filter((row) => row.state === "ready" && row.source !== null && row.source.kind !== "search");
  const [picked, setPicked] = useState<string | null>(() => (ready.find((row) => row.source?.kind === "video") ?? ready[0])?.source?.key ?? null);
  const using = useMemo(() => skillsInUse(skills, rows), [skills, rows]);
  const orbiting = orbits(rows, understanding);
  const source = (ready.find((row) => row.source?.key === picked) ?? ready.find((row) => row.source?.kind === "video") ?? ready[0])?.source ?? null;
  const pending = rows.filter((row) => row.state === "working" || row.state === "trouble");
  const moments = ready.reduce((total, row) => total + (row.source?.moments.length ?? 0), 0);
  const stats: (readonly [string, string])[] = [
    [String(moments), moments === 1 ? "Moment" : "Moments"],
    [String(ready.length), ready.length === 1 ? "Source" : "Sources"],
    [String(understanding?.steps.length ?? 0), "Steps"],
    [String(using.length), using.length === 1 ? "Skill" : "Skills"],
  ];

  const leave = useCallback(
    (then: () => void) => {
      setLeaving(true);
      window.setTimeout(then, leaveMs);
    },
    [],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        leave(onClose);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave, onClose]);

  const pick = (key: string) => {
    if (key !== "job") {
      setPicked(key);
      setRight("source");
    }
  };

  const say = (text: string, mode: TalkMode) => {
    setRight("talk");
    onSend(text, mode);
  };

  return createPortal(
    <div className={`ux-shade fixed inset-0 z-50 grid place-items-center p-[4vh_4vw] ${leaving ? "ux-shade-leave" : ""}`} onClick={() => leave(onClose)}>
    <div role="dialog" aria-modal="true" aria-label="Inside VENOM" onClick={(event) => event.stopPropagation()} className={`holo inside ux-window relative flex h-full max-h-[1000px] w-full max-w-[1640px] flex-col overflow-hidden ${leaving ? "inside-leave" : "inside-enter"}`} style={{ transformOrigin: `${origin.x}px ${origin.y}px` }}>
      <div className="inside-deep pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="inside-stars pointer-events-none absolute inset-0" aria-hidden="true" />

      <header className="relative flex flex-wrap items-center justify-between gap-4 px-7 pt-6 pb-4">
        <div>
          <span className="holo-neon font-mono text-[12px] tracking-[0.3em] uppercase">Inside VENOM</span>
          <h2 className="mt-0.5 text-[30px] leading-tight font-extrabold text-ink italic">
            What I <span className="holo-shine">understood</span>
          </h2>
        </div>
        <WindowControls
          large
          controls={[
            { label: "Minimize", icon: "dash", onPress: () => leave(onMinimize) },
            { label: "Make small", icon: "shrink", onPress: () => leave(onClose) },
            { label: "Back to the job", icon: "cross", onPress: () => leave(onClose) },
          ]}
        />
      </header>

      <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto px-7 pb-7 lg:grid-cols-[minmax(300px,420px)_minmax(0,1fr)_minmax(320px,410px)] lg:overflow-hidden">
        <section aria-label="My plan" className="ux-card flex min-h-0 flex-col gap-3 p-[18px] lg:order-1">
          <div className="ux-tabs self-start" role="tablist">
            {(
              [
                ["plan", `The plan · ${understanding?.steps.length ?? 0}`],
                ["sources", `Sources · ${ready.length}`],
                ["skills", `Skills · ${using.length}`],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={left === id} onClick={() => setLeft(id)} className={`ux-tab ${left === id ? "ux-tab-on" : ""}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {understanding === null ? (
              trouble === null || thinking ? (
                <div className="flex flex-col gap-2.5">
                  <p className="text-[15px] leading-relaxed text-ink-muted">Reading the job and everything you gave me.</p>
                  {[86, 70, 78].map((width) => (
                    <span key={width} className="h-3 animate-pulse rounded-full bg-[var(--holo-line)] motion-reduce:animate-none" style={{ width: `${width}%` }} />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <p className="holo-gold flex items-start gap-2 text-[14px] leading-relaxed">
                    <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
                    {trouble}
                  </p>
                  <button type="button" onClick={onRetry} className={`${button.secondary} self-start`}>
                    <Icon name="retry" className="h-4 w-4" />
                    Try again
                  </button>
                </div>
              )
            ) : left === "plan" ? (
              <Plan understanding={understanding} rows={rows} skills={using} />
            ) : left === "sources" ? (
              <Sources
                understanding={understanding}
                rows={rows}
                onPick={(key) => {
                  pick(key);
                }}
              />
            ) : (
              <Skills skills={using} />
            )}
          </div>
        </section>

        <div className="flex min-h-0 lg:order-2">
          <Stage understanding={understanding} thinking={thinking} orbiting={orbiting} picked={source?.key ?? null} onPick={pick} stats={stats} onAnswer={onAnswer} />
        </div>

        <section aria-label="Sources and talk" className="ux-card flex min-h-[420px] flex-col gap-3 p-4 lg:order-3">
          <div className="ux-tabs self-start" role="tablist">
            <button type="button" role="tab" aria-selected={right === "source"} onClick={() => setRight("source")} className={`ux-tab ${right === "source" ? "ux-tab-on" : ""}`}>
              Source
            </button>
            <button type="button" role="tab" aria-selected={right === "talk"} onClick={() => setRight("talk")} className={`ux-tab ${right === "talk" ? "ux-tab-on" : ""}`}>
              Talk · {talk.length}
            </button>
          </div>
          {right === "source" && pending.length > 0 && <Exploring rows={pending} />}
          {right === "source" ? (source !== null || pending.length === 0) ? <SourceView source={source} understanding={understanding} /> : <span className="flex-1" /> : <TalkLines talk={talk} thinking={thinking} />}
          <Say thinking={thinking} onSend={say} />
        </section>
      </div>
    </div>
    </div>,
    document.body,
  );
}
