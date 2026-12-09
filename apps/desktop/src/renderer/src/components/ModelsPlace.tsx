import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ranked, typicalAnswersPerJob, type Engine, type EngineClass, type EngineLevel, type EngineScores, type ModelScore, type PowerHistory, type PowerSpend, type PowerStatus, type Proficiency } from "@venom/contracts";
import { modelFace } from "../model-face.ts";
import type { PowerState } from "../use-power.ts";
import { button, text } from "../ui.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { Place } from "./Place.tsx";
import { Trouble } from "./Trouble.tsx";

interface ClassView {
  readonly title: string;
  readonly short: string;
  readonly blurb: string;
  readonly icon: IconName;
}

const classView: Record<EngineClass, ClassView> = {
  free: { title: "Free engines", short: "Free", blurb: "No power needed. A set number of answers every day.", icon: "sparkle" },
  swift: { title: "Swift engines", short: "Swift", blurb: "Fast and light. Each answer spends a little power.", icon: "bolt" },
  titan: { title: "Titan engines", short: "Titan", blurb: "The strongest thinkers. Each answer spends the most power.", icon: "chip" },
};

const classOrder: readonly EngineClass[] = ["free", "swift", "titan"];

export const levelView: Record<EngineLevel, { readonly word: string; readonly bars: number; readonly good: string }> = {
  simple: { word: "Simple", bars: 1, good: "Open an app, type a note, a quick look-up." },
  everyday: { word: "Everyday", bars: 2, good: "Browse, read, fill forms, switch accounts, download." },
  advanced: { word: "Advanced", bars: 3, good: "Long jobs, installs, coding, many apps at once." },
};

const lowJobs = 10;

const fullJobs = 50;

const meterSegments = 20;

const ownerPacks: readonly number[] = [10_000, 50_000, 100_000];

const skills: readonly { readonly key: keyof Proficiency; readonly label: string }[] = [
  { key: "thinking", label: "Thinking" },
  { key: "coding", label: "Coding" },
  { key: "writing", label: "Writing" },
  { key: "speed", label: "Speed" },
  { key: "long_memory", label: "Memory" },
];

const count = new Intl.NumberFormat();

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const day = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });

export function engineName(engines: readonly Engine[], power: PowerStatus): string {
  return engines.find((engine) => engine.id === power.engine)?.name ?? power.engine.charAt(0).toUpperCase() + power.engine.slice(1);
}

function corner(index: number, radius: number): readonly [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / skills.length;
  return [60 + radius * Math.cos(angle), 60 + radius * Math.sin(angle)];
}

function shape(radius: (index: number) => number): string {
  return skills.map((_, index) => corner(index, radius(index)).join(",")).join(" ");
}

function Radar({ proficiency, live }: { readonly proficiency: Proficiency; readonly live: boolean }) {
  const id = useId();
  const fill = `${id}-fill`;
  const summary = skills.map(({ key, label }) => `${label} ${proficiency[key]} of 5`).join(", ");

  return (
    <figure className="relative mx-auto w-full max-w-[170px]" role="img" aria-label={summary}>
      <svg viewBox="-14 -6 148 132" className="w-full overflow-visible">
        <defs>
          <radialGradient id={fill} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#c2ffdb" stopOpacity={live ? 0.55 : 0.4} />
            <stop offset="100%" stopColor="#1ff25c" stopOpacity={live ? 0.28 : 0.14} />
          </radialGradient>
        </defs>
        {[1, 2, 3, 4, 5].map((ring) => (
          <polygon key={ring} points={shape(() => ring * 9)} fill="none" stroke="rgba(120,255,160,0.12)" strokeWidth={ring === 5 ? 1 : 0.6} />
        ))}
        {skills.map((skill, index) => {
          const [x, y] = corner(index, 45);
          return <line key={skill.key} x1={60} y1={60} x2={x} y2={y} stroke="rgba(120,255,160,0.1)" strokeWidth={0.6} />;
        })}
        <polygon
          points={shape((index) => proficiency[skills[index]!.key] * 9)}
          fill={`url(#${fill})`}
          stroke="#4dff7c"
          strokeWidth={1.4}
          strokeLinejoin="round"
          style={{ filter: "drop-shadow(0 0 6px rgba(31,242,92,0.7))" }}
        />
        {skills.map((skill, index) => {
          const [x, y] = corner(index, proficiency[skill.key] * 9);
          return <circle key={skill.key} cx={x} cy={y} r={2.1} fill="#effff3" />;
        })}
        {skills.map((skill, index) => {
          const [x, y] = corner(index, 57);
          return (
            <text key={skill.key} x={x} y={y + 3} textAnchor={x < 55 ? "end" : x > 65 ? "start" : "middle"} className="fill-ink-faint font-mono text-[7.5px] uppercase tracking-[0.12em]">
              {skill.label}
            </text>
          );
        })}
      </svg>
    </figure>
  );
}

export function LevelBadge({ level }: { readonly level: EngineLevel }) {
  const view = levelView[level];
  return (
    <span className="hud inline-flex shrink-0 items-center gap-2 rounded-full border border-green-400/30 bg-green-400/[0.07] px-2.5 py-1 text-[9px] text-green-200" title={view.good}>
      <span className="flex items-end gap-[3px]" aria-hidden="true">
        {[1, 2, 3].map((bar) => (
          <span key={bar} className={`w-[3px] rounded-full ${bar <= view.bars ? "bg-green-300 shadow-[0_0_6px_rgba(77,255,124,0.9)]" : "bg-white/15"}`} style={{ height: `${4 + bar * 3}px` }} />
        ))}
      </span>
      {view.word}
    </span>
  );
}

function Reactor({ share, value, unit, low }: { readonly share: number; readonly value: string; readonly unit: string; readonly low: boolean }) {
  const id = useId();
  const arc = `${id}-arc`;
  const length = 2 * Math.PI * 84;
  const tone = low ? ["#ffe2a8", "#f2c46d", "#c98a1e"] : ["#c2ffdb", "#4dff7c", "#0fc443"];

  return (
    <div className="relative grid h-[200px] w-[200px] shrink-0 place-items-center">
      <span className={`absolute inset-6 animate-breathe rounded-full blur-2xl ${low ? "bg-amber-400/15" : "bg-green-500/15"}`} aria-hidden="true" />
      <svg viewBox="0 0 200 200" className="absolute inset-0" aria-hidden="true">
        <defs>
          <linearGradient id={arc} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={tone[0]} />
            <stop offset="60%" stopColor={tone[1]} />
            <stop offset="100%" stopColor={tone[2]} />
          </linearGradient>
        </defs>
        <circle cx={100} cy={100} r={96} fill="none" stroke="rgba(120,255,160,0.18)" strokeWidth={1} strokeDasharray="1 5" />
        <circle cx={100} cy={100} r={84} fill="none" stroke="rgba(120,255,160,0.08)" strokeWidth={10} />
        <circle
          cx={100}
          cy={100}
          r={84}
          fill="none"
          stroke={`url(#${arc})`}
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={`${length * share} ${length}`}
          transform="rotate(-90 100 100)"
          className="transition-[stroke-dasharray] duration-700 ease-ui"
          style={{ filter: `drop-shadow(0 0 8px ${low ? "rgba(242,196,109,0.8)" : "rgba(31,242,92,0.8)"})` }}
        />
        <g className="origin-center animate-spin-slow">
          <circle cx={100} cy={100} r={68} fill="none" stroke="rgba(120,255,160,0.25)" strokeWidth={1} strokeDasharray="30 12 4 12" />
        </g>
      </svg>
      <div className="relative flex flex-col items-center gap-0.5">
        <span className="hud text-[9px] text-ink-faint">about</span>
        <span className={`tabular text-[40px] leading-none font-semibold ${low ? "text-status-wait" : "neon-text"}`}>{value}</span>
        <span className="hud max-w-[150px] text-center text-[9.5px] text-ink-muted">{unit}</span>
      </div>
    </div>
  );
}

function Readout({ label, value, tone = "ink" }: { readonly label: string; readonly value: string; readonly tone?: "ink" | "green" | "wait" }) {
  const color = tone === "green" ? "text-green-300" : tone === "wait" ? "text-status-wait" : "text-ink";
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-control border border-line-subtle bg-black/25 px-3 py-2.5 sm:px-4 sm:py-3">
      <dt className="hud truncate text-[8.5px] text-ink-faint sm:text-[9.5px]">{label}</dt>
      <dd className={`tabular whitespace-nowrap text-[13px] font-semibold sm:text-[17px] ${color}`}>{value}</dd>
    </div>
  );
}

function LowPower({ jobs }: { readonly jobs: number }) {
  const lit = Math.max(1, Math.round((jobs / lowJobs) * meterSegments));
  return (
    <div role="status" className="relative flex items-center gap-4 overflow-hidden rounded-control border border-amber-300/25 bg-linear-to-r from-amber-400/[0.10] via-amber-400/[0.03] to-transparent px-4 py-3 shadow-[inset_0_1px_0_rgba(255,226,168,0.08),0_0_34px_-16px_rgba(242,196,109,0.9)]">
      <span className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-shimmer bg-linear-to-r from-transparent via-amber-200/[0.07] to-transparent" aria-hidden="true" />
      <span className="relative grid h-10 w-10 shrink-0 place-items-center" aria-hidden="true">
        <span className="absolute inset-0 animate-ping rounded-full border border-amber-300/30" />
        <span className="absolute inset-0 rounded-full border border-amber-300/50 bg-amber-400/10 shadow-[0_0_18px_-4px_rgba(242,196,109,0.9)]" />
        <Icon name="bolt" className="relative h-4 w-4 text-amber-200" />
      </span>
      <div className="relative flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex items-baseline justify-between gap-2 whitespace-nowrap">
          <span className="hud text-[9.5px] text-amber-200/90">Low power</span>
          <span className="tabular text-[13px] font-semibold text-amber-100">{jobs === 1 ? "1 job left" : `${count.format(jobs)} jobs left`}</span>
        </span>
        <span className="flex gap-[3px]" aria-hidden="true">
          {Array.from({ length: meterSegments }, (_, index) => (
            <span key={index} className={`h-[5px] flex-1 rounded-[2px] ${index < lit ? "bg-amber-300 shadow-[0_0_8px_rgba(242,196,109,0.9)]" : "bg-white/[0.06]"}`} />
          ))}
        </span>
      </div>
    </div>
  );
}

function Core({ power, engine, name, onSpent, onScores, onAdd }: { readonly power: PowerStatus; readonly engine: Engine | null; readonly name: string; readonly onSpent: () => void; readonly onScores: () => void; readonly onAdd: () => void }) {
  const free = power.engine_class === "free";
  const freeLeft = Math.max(0, power.free_daily_answers - power.free_used_today);
  const low = !free && power.jobs_left < lowJobs;
  const share = free ? (power.free_daily_answers === 0 ? 0 : freeLeft / power.free_daily_answers) : Math.min(1, power.jobs_left / fullJobs);

  return (
    <section
      aria-label="Power core"
      className={`relative overflow-hidden rounded-panel p-5 sm:p-6 ${low ? "glass shadow-[0_0_0_1px_rgba(242,196,109,0.35),0_0_40px_-14px_rgba(242,196,109,0.6)]" : "glass-glow"}`}
    >
      <span className={`pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full blur-3xl ${low ? "bg-amber-400/10" : "bg-green-500/10"}`} aria-hidden="true" />
      <div className="relative flex flex-col items-center gap-6 md:flex-row md:items-center">
        <Reactor
          share={share}
          value={count.format(free ? freeLeft : power.jobs_left)}
          unit={free ? "free answers today" : `${name} jobs left`}
          low={low}
        />
        <div className="flex w-full min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="hud text-[10px] text-green-300/80">Engine in use</span>
              <span className="flex flex-wrap items-center gap-2.5 text-2xl font-semibold tracking-tight text-ink">
                <span className="grid h-8 w-8 place-items-center rounded-full border border-green-400/40 bg-green-400/10 shadow-mark">
                  <Icon name={classView[power.engine_class].icon} className="h-4 w-4 text-green-300" />
                </span>
                {name}
                {engine !== null && <LevelBadge level={engine.level} />}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2 max-sm:order-last">
              <button type="button" onClick={onSpent} className={button.icon} aria-label="What I spent" title="What I spent">
                <Icon name="eye" className="h-4 w-4" />
              </button>
              {power.owner && (
                <button type="button" onClick={onScores} className={button.icon} aria-label="Scoreboard" title="Scoreboard">
                  <Icon name="trophy" className="h-4 w-4" />
                </button>
              )}
              {power.owner && (
                <button type="button" onClick={onAdd} className={`${button.primary} max-sm:flex-1`}>
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  Add power
                </button>
              )}
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-2 sm:gap-2.5">
            {free ? (
              <>
                <Readout label="Free" value={`${freeLeft} / ${power.free_daily_answers}`} tone="green" />
                <Readout label="Refill" value={clock.format(new Date(power.free_resets_at))} />
                <Readout label="Power" value={count.format(power.balance)} />
              </>
            ) : (
              <>
                <Readout label="Power" value={count.format(power.balance)} tone={low ? "wait" : "ink"} />
                <Readout label="Per job" value={`~${count.format(power.per_job)}`} />
                <Readout label="Today" value={count.format(power.spent_today)} tone="green" />
              </>
            )}
          </dl>
          {low ? <LowPower jobs={power.jobs_left} /> : <p className={`${text.detail} text-ink-faint`}>{free ? "Free engines need no power. Your answers come back every day." : "Counted from what your jobs really cost."}</p>}
        </div>
      </div>
    </section>
  );
}

function ClassSwitch({ chosen, available, onChoose }: { readonly chosen: EngineClass; readonly available: readonly EngineClass[]; readonly onChoose: (value: EngineClass) => void }) {
  return (
    <div role="tablist" aria-label="Engine classes" className="glass flex w-full gap-1 rounded-full p-1 sm:w-fit">
      {available.map((engineClass) => {
        const active = engineClass === chosen;
        return (
          <button
            key={engineClass}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChoose(engineClass)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-full px-5 py-2 text-[13px] font-medium transition-[color,background-color,box-shadow] duration-300 ease-ui sm:flex-none ${
              active ? "bg-linear-to-b from-green-400/25 to-green-600/10 text-green-300 shadow-glow" : "text-ink-muted hover:text-ink"
            }`}
          >
            <Icon name={classView[engineClass].icon} className="h-3.5 w-3.5" />
            {classView[engineClass].short}
          </button>
        );
      })}
    </div>
  );
}

function EngineTile({ engine, current, busy, onChoose }: { readonly engine: Engine; readonly current: boolean; readonly busy: boolean; readonly onChoose: () => void }) {
  return (
    <li className={`group relative flex animate-rise flex-col gap-3 overflow-hidden rounded-panel p-5 transition-transform duration-300 ease-ui hover:-translate-y-0.5 ${current ? "glass-glow ring-live" : "glass"}`}>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-green-300/50 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className={`text-lg font-semibold tracking-tight ${current ? "neon-text" : "text-ink"}`}>{engine.name}</span>
          <span className={text.support}>{engine.tagline}</span>
        </div>
        {current ? (
          <span className="hud flex shrink-0 items-center gap-1.5 rounded-full border border-green-400/40 bg-green-400/10 px-2.5 py-1 text-[9px] text-green-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-400" />
            Live
          </span>
        ) : (
          <LevelBadge level={engine.level} />
        )}
      </div>
      <div className="flex items-start gap-2.5 rounded-control border border-line-subtle bg-black/25 px-3 py-2.5">
        {current && <LevelBadge level={engine.level} />}
        <span className="text-[12.5px] leading-snug text-ink-muted">{levelView[engine.level].good}</span>
      </div>
      <Radar proficiency={engine.proficiency} live={current} />
      <div className="mt-auto flex items-center justify-between gap-3 border-t border-line-subtle pt-3">
        <span className="flex items-center gap-1.5 text-[12px] text-ink-muted">
          <Icon name="bolt" className="h-3 w-3 text-green-400" />
          {engine.class === "free" ? "No power needed" : `About ${count.format(engine.typical_power * typicalAnswersPerJob)} per job`}
        </span>
        {current ? (
          <span className="text-[12px] font-medium text-green-300">Thinking with this</span>
        ) : (
          <button type="button" onClick={onChoose} disabled={busy} className={button.gateApprove} aria-label={`Use ${engine.name}`}>
            {busy ? "Switching" : "Use"}
            {!busy && <Icon name="arrow" className="h-3 w-3" />}
          </button>
        )}
      </div>
    </li>
  );
}

function Sheet({ title, icon, onClose, children }: { readonly title: string; readonly icon: IconName; readonly onClose: () => void; readonly children: ReactNode }) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-40 grid animate-rise place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="glass-strong relative flex max-h-full w-full max-w-[520px] flex-col gap-5 overflow-y-auto rounded-overlay p-6 shadow-[0_0_80px_-20px_rgba(31,242,92,0.6)]"
      >
        <span className="pointer-events-none absolute -top-24 -right-20 h-56 w-56 rounded-full bg-green-500/15 blur-3xl" aria-hidden="true" />
        <header className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-control border border-green-400/35 bg-linear-to-br from-green-400/20 to-green-700/5 shadow-mark">
            <Icon name={icon} className="h-5 w-5 text-green-300" />
          </span>
          <div className="flex flex-1 flex-col gap-0.5">
            <span className="hud text-[9.5px] text-green-300/70">Power core</span>
            <h2 className="text-xl font-semibold tracking-tight text-ink">{title}</h2>
          </div>
          <button type="button" onClick={onClose} className={button.icon} aria-label="Close">
            <Icon name="cross" className="h-4 w-4" />
          </button>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
}

function AddPower({ power, name, adding, onAdd, onClose }: { readonly power: PowerStatus; readonly name: string; readonly adding: boolean; readonly onAdd: (units: number) => void; readonly onClose: () => void }) {
  const [picked, setPicked] = useState(ownerPacks[1]!);
  const perJob = Math.max(1, power.per_job);

  return (
    <Sheet title="Add power" icon="bolt" onClose={onClose}>
      <p className={`${text.support} relative`}>Free for you, the owner. Jobs counted for {name}.</p>
      <ul className="relative flex flex-col gap-2.5">
        {ownerPacks.map((units) => {
          const active = units === picked;
          return (
            <li key={units}>
              <button
                type="button"
                onClick={() => setPicked(units)}
                aria-pressed={active}
                className={`flex w-full items-center gap-4 rounded-panel border p-4 text-left transition-colors duration-200 ease-ui ${active ? "border-green-400/50 bg-green-400/[0.07] shadow-glow" : "border-line bg-white/[0.02] hover:border-green-400/30"}`}
              >
                <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full border ${active ? "border-green-300/60 bg-green-400/15" : "border-green-400/25 bg-green-400/[0.06]"}`}>
                  <Icon name="bolt" className="h-5 w-5 text-green-300" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="tabular text-[15px] font-semibold text-ink">{count.format(units)} power</span>
                  <span className="tabular text-[12.5px] text-ink-muted">about {count.format(Math.floor(units / perJob))} jobs</span>
                </span>
                {active && (
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-green-400 text-black">
                    <Icon name="check" className="h-3 w-3" />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => onAdd(picked)} disabled={adding} className={`${button.primary} relative w-full`}>
        <Icon name="plus" className="h-3.5 w-3.5" />
        {adding ? "Adding" : `Add ${count.format(picked)}`}
      </button>
    </Sheet>
  );
}

function when(at: string): string {
  const moment = new Date(at);
  const today = new Date();
  return moment.toDateString() === today.toDateString() ? clock.format(moment) : day.format(moment);
}

function SpendRow({ item, engines }: { readonly item: PowerSpend; readonly engines: readonly Engine[] }) {
  const added = item.kind === "grant";
  const engine = engines.find((known) => known.id === item.engine)?.name ?? null;
  const detail = added ? when(item.at) : [engine, `${item.answers} ${item.answers === 1 ? "answer" : "answers"}`, when(item.at)].filter((part) => part !== null).join(" · ");
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${added ? "bg-green-400/15 text-green-300" : "bg-white/[0.05] text-ink-muted"}`}>
        <Icon name={added ? "plus" : item.kind === "chat" ? "chat" : "check"} className="h-3.5 w-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] font-medium text-ink">{added ? "Added power" : item.title}</span>
        <span className="truncate text-[12px] text-ink-faint">{detail}</span>
      </div>
      <span className={`tabular shrink-0 text-[14px] font-semibold ${added ? "text-green-300" : "text-ink"}`}>{added ? `+${count.format(item.units)}` : count.format(item.units)}</span>
    </li>
  );
}

function Spent({ history, balance, engines, onClose }: { readonly history: PowerHistory | null; readonly balance: number; readonly engines: readonly Engine[]; readonly onClose: () => void }) {
  return (
    <Sheet title="What I spent" icon="eye" onClose={onClose}>
      <dl className="relative grid grid-cols-3 gap-2">
        <Readout label="Today" value={history === null ? "..." : count.format(history.spent_today)} tone="green" />
        <Readout label="This week" value={history === null ? "..." : count.format(history.spent_week)} />
        <Readout label="Left" value={count.format(balance)} />
      </dl>
      {history !== null && history.items.length === 0 ? (
        <p className={`${text.support} relative`}>Nothing spent yet.</p>
      ) : (
        <ul className="relative flex flex-col divide-y divide-line-subtle rounded-panel border border-line-subtle bg-black/25">
          {(history?.items ?? []).map((item) => (
            <SpendRow key={`${item.kind}-${item.at}-${item.title}`} item={item} engines={engines} />
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function Ring({ share, first }: { readonly share: number | null; readonly first: boolean }) {
  const radius = 22;
  const around = 2 * Math.PI * radius;
  return (
    <span className="relative grid h-12 w-12 shrink-0 place-items-center sm:h-[60px] sm:w-[60px]">
      <svg viewBox="0 0 56 56" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="28" cy="28" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="5" />
        {share !== null && (
          <circle
            cx="28"
            cy="28"
            r={radius}
            fill="none"
            stroke={first ? "#3dff74" : "rgba(61,255,116,0.55)"}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={`${around * share} ${around}`}
            className={first ? "drop-shadow-[0_0_5px_rgba(31,242,92,0.9)]" : ""}
          />
        )}
      </svg>
      <span className="text-[11.5px] font-semibold text-ink sm:text-[13px]">{share === null ? "New" : `${Math.round(share * 100)}%`}</span>
    </span>
  );
}

function ScoreRow({ score, rank, needed }: { readonly score: ModelScore; readonly rank: number; readonly needed: number }) {
  const first = rank === 1;
  const face = modelFace(score.model);
  const share = score.jobs === 0 ? null : score.finished / score.jobs;
  return (
    <li className={`relative flex flex-col gap-3 overflow-hidden rounded-panel p-4 ${first ? "glass-glow ring-live" : "glass"}`}>
      <div className="flex items-center gap-3">
        <span className={`hud grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] ${first ? "bg-green-400 text-black shadow-[0_0_16px_-2px_rgba(31,242,92,0.9)]" : "border border-white/15 text-ink-muted"}`}>{rank}</span>
        <Ring share={share} first={first} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className={`text-[16px] font-semibold tracking-tight ${first ? "neon-text" : "text-ink"}`}>{face.name}</span>
            <span className={`hud rounded-full border px-2 py-0.5 text-[8.5px] ${first ? "border-green-400/40 bg-green-400/10 text-green-300" : "border-white/12 text-ink-muted"}`}>{first ? "Goes first" : "Backup"}</span>
          </span>
          <span className="text-[12px] text-ink-muted">{score.jobs === 0 ? `${face.maker} · no jobs yet` : `${face.maker} · finished ${score.finished} of ${score.jobs}`}</span>
        </span>
      </div>
      {score.jobs > 0 && (
        <dl className="grid grid-cols-3 gap-2">
          <Readout label="Moves" value={score.moves.toFixed(1)} />
          <Readout label="Time" value={`${Math.round(score.seconds)} s`} />
          <Readout label="Cost" value={`${(score.cost_micro_usd / 10_000).toFixed(1)}¢`} />
        </dl>
      )}
      {!ranked(score) && (
        <div className="flex items-center gap-3">
          <span className="relative h-2 flex-1 rounded-full border border-white/10 bg-white/[0.04]">
            <span className="absolute inset-y-0 left-0 rounded-full bg-linear-to-b from-[#8dffb0] to-[#0d9a3a] shadow-[0_0_10px_-1px_rgba(31,242,92,0.9)]" style={{ width: `${(score.jobs / needed) * 100}%` }} />
          </span>
          <span className="text-[12px] text-ink-muted">{`${score.jobs} of ${needed} jobs to rank`}</span>
        </div>
      )}
    </li>
  );
}

function Scoreboard({ scores, engines, onClose }: { readonly scores: EngineScores | null; readonly engines: readonly Engine[]; readonly onClose: () => void }) {
  const engine = scores === null ? null : (engines.find((each) => each.id === scores.engine) ?? null);
  return (
    <Sheet title="Scoreboard" icon="trophy" onClose={onClose}>
      {scores === null ? (
        <p className={`${text.support} relative`}>Counting your jobs…</p>
      ) : (
        <>
          <div className="relative flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-control border border-line-subtle bg-black/25 px-3.5 py-2.5">
            <span className="text-[15px] font-semibold text-ink">{engine?.name ?? scores.engine}</span>
            {engine !== null && <LevelBadge level={engine.level} />}
            <span className="w-full text-[12px] text-ink-muted sm:ml-auto sm:w-auto">{`Each job on average, last ${scores.days} days`}</span>
          </div>
          <ol className="relative flex flex-col gap-3">
            {scores.models.map((score, index) => (
              <ScoreRow key={score.model} score={score} rank={index + 1} needed={scores.needed} />
            ))}
          </ol>
          <p className="relative flex items-start gap-2 text-[12.5px] leading-snug text-ink-muted">
            <Icon name="sparkle" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-400" />
            {`VENOM tries them in this order. The order changes on its own once a model has ${scores.needed} jobs and does clearly better.`}
          </p>
        </>
      )}
    </Sheet>
  );
}

export function ModelsPlace({ state }: { readonly state: PowerState }) {
  const { power, engines, choosing, failure, history, scores, adding, choose, loadHistory, loadScores, add } = state;
  const available = classOrder.filter((engineClass) => engines.some((engine) => engine.class === engineClass));
  const [picked, setPicked] = useState<EngineClass | null>(null);
  const [open, setOpen] = useState<"spent" | "scores" | "add" | null>(null);
  const chosen = picked ?? power?.engine_class ?? available[0] ?? "free";
  const group = engines.filter((engine) => engine.class === chosen);
  const close = () => setOpen(null);
  const name = power === null ? "" : engineName(engines, power);

  return (
    <Place title="Models" eyebrow="Brain core" icon="bolt" width="wide">
      <p className={text.support}>The engine VENOM thinks with, and the power you have left.</p>
      {power !== null && (
        <Core
          power={power}
          engine={engines.find((engine) => engine.id === power.engine) ?? null}
          name={name}
          onSpent={() => {
            setOpen("spent");
            void loadHistory();
          }}
          onScores={() => {
            setOpen("scores");
            void loadScores();
          }}
          onAdd={() => setOpen("add")}
        />
      )}
      {failure !== null && <Trouble reason={failure} />}
      {available.length > 0 && (
        <section aria-label={classView[chosen].title} className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <ClassSwitch chosen={chosen} available={available} onChoose={setPicked} />
            <p className={`${text.support} sm:text-right`}>{classView[chosen].blurb}</p>
          </div>
          <ul key={chosen} className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {group.map((engine) => (
              <EngineTile key={engine.id} engine={engine} current={power?.engine === engine.id} busy={choosing !== null} onChoose={() => void choose(engine.id)} />
            ))}
          </ul>
        </section>
      )}
      {open === "spent" && power !== null && <Spent history={history} balance={power.balance} engines={engines} onClose={close} />}
      {open === "scores" && power?.owner === true && <Scoreboard scores={scores} engines={engines} onClose={close} />}
      {open === "add" && power !== null && power.owner && (
        <AddPower
          power={power}
          name={name}
          adding={adding}
          onClose={close}
          onAdd={(units) => {
            void add(units).then((done) => done && setOpen(null));
          }}
        />
      )}
    </Place>
  );
}
