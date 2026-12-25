import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as PressEvent } from "react";
import type { Task } from "@venom/contracts";
import type { Job } from "../../../shared/bridge.ts";
import { changedBlock, dayHours, dayNames, dayOf, firstFree, fits, hourOf, placed, planned, spotOf, withDay, type DayPlan, type JobBlock, type JobPlan, type PlanSpot } from "../../../shared/job-plan.ts";
import { arcPath, halfHour, hourAt, hoursWords, hourWords, isActive, orbitJobs, shortTitle, spotAt, startWords, track, wheelShift, type OrbitJob } from "../orbit-view.ts";
import { button } from "../ui.ts";
import { Icon } from "./Icon.tsx";

export interface JobsOrbitProps {
  readonly jobs: readonly Job[];
  readonly tasks: ReadonlyMap<string, Task>;
  readonly plan: JobPlan;
  readonly picked: string | null;
  readonly reading: ReadonlySet<string>;
  readonly doing: (taskId: string) => string | null;
  readonly asking: (taskId: string) => boolean;
  readonly onPick: (id: string) => void;
  readonly onPlan: (plan: JobPlan) => void;
  readonly onStart: (id: string) => Promise<string | null>;
  readonly onStop: (taskId: string) => void;
  readonly onWatch: () => void;
  readonly onRemove: (id: string) => void;
  readonly onWrite: () => void;
  readonly onTalk: () => void;
}

type Drag =
  | { readonly kind: "move"; block: JobBlock; readonly grip: number; out: boolean }
  | { readonly kind: "stretch"; block: JobBlock }
  | { readonly kind: "bring"; readonly job: string; readonly x: number; readonly y: number; on: boolean };

const cells = Array.from({ length: dayHours }, (_, index) => index);
const hours = Array.from({ length: 24 }, (_, index) => index);
const stars = Array.from({ length: 26 }, (_, index) => ({ left: `${(index * 37) % 100}%`, top: `${(index * 61 + 9) % 100}%`, animationDelay: `${-(index % 9)}s` }));
const loopPath = "M105 37C125 6 190 2 194 37S125 68 105 37 20 2 16 37 85 68 105 37";
const rowHeight = 75;
const warnMs = 1600;
const clockMs = 30_000;
const sideHours = { left: 6, right: 18 } as const;

const toned = (tone: number, more: CSSProperties = {}) => ({ "--tone": `var(--orbit-${tone})`, ...more }) as CSSProperties;

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), clockMs);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function Block({ block, job, index, onGrab, onStretch, onKey }: { readonly block: JobBlock; readonly job: OrbitJob; readonly index: number; readonly onGrab: (event: PressEvent) => void; readonly onStretch: (event: PressEvent) => void; readonly onKey: (event: KeyboardEvent) => void }) {
  const end = block.start + block.hours;
  const middle = block.start + block.hours / 2;
  const below = middle < sideHours.left || middle > sideHours.right;
  const [endX, endY] = spotAt(end - 0.12, track);
  const words = shortTitle(job.title, Math.floor(block.hours * 7) - 2);
  return (
    <g className="orbit-block" style={toned(job.tone)} tabIndex={0} role="button" aria-label={`${job.title}, ${hourWords(block.start)} to ${hourWords(end)}`} onPointerDown={onGrab} onKeyDown={onKey}>
      <path d={arcPath(block.start, end, track)} className="orbit-block-glow" />
      <path d={arcPath(block.start, end, track)} className="orbit-block-body" />
      <path d={arcPath(block.start, end, track + 15)} className="orbit-block-shine" />
      <path id={`orbit-name-${index}`} d={arcPath(block.start, end, below ? track + 5 : track - 5, below)} fill="none" />
      <text className="orbit-block-name">
        <textPath href={`#orbit-name-${index}`} startOffset="50%" textAnchor="middle">
          {words}
        </textPath>
      </text>
      <circle cx={endX} cy={endY} r="8" className="orbit-block-end" onPointerDown={onStretch} />
    </g>
  );
}

function Breaks({ day }: { readonly day: DayPlan }) {
  const blocks = [...day].sort((left, right) => left.start - right.start);
  return blocks.slice(0, -1).map((block, index) => {
    const from = block.start + block.hours;
    const to = blocks[index + 1]?.start ?? from;
    return to <= from ? null : (
      <g key={from}>
        <path d={arcPath(from + 0.2, to - 0.2, track)} className="orbit-break" />
        {to - from >= 2 && (
          <>
            <path id={`orbit-break-${index}`} d={arcPath(from, to, track + 9)} fill="none" />
            <text className="orbit-soft" fontSize="14">
              <textPath href={`#orbit-break-${index}`} startOffset="50%" textAnchor="middle">
                break
              </textPath>
            </text>
          </>
        )}
      </g>
    );
  });
}

function Face() {
  const [sunX, sunY] = spotAt(12, 178);
  const [moonX, moonY] = spotAt(0, 178);
  return (
    <>
      <defs>
        <linearGradient id="orbit-rim" x2="1" y2="1">
          <stop stopColor="var(--tone-venom)" />
          <stop offset="0.35" stopColor="var(--tone-teal)" />
          <stop offset="0.65" stopColor="var(--tone-page)" />
          <stop offset="1" stopColor="var(--tone-skill)" />
        </linearGradient>
        <radialGradient id="orbit-core" cx="0.36" cy="0.27">
          <stop offset="0" stopColor="#e4ffee" />
          <stop offset="0.3" stopColor="#57f08d" />
          <stop offset="0.72" stopColor="#2bcf62" />
          <stop offset="1" stopColor="#0c8f39" />
        </radialGradient>
      </defs>
      <g className="orbit-turn">
        <circle cx="310" cy="310" r="303" fill="none" stroke="url(#orbit-rim)" strokeWidth="2.5" />
        <circle cx="310" cy="7" r="5" className="orbit-comet" />
      </g>
      <circle cx="310" cy="310" r={track} className="orbit-track" />
      <path d={arcPath(18, 30, track)} className="orbit-night" />
      <circle cx="310" cy="310" r="260" className="orbit-hair" />
      <circle cx="310" cy="310" r="204" className="orbit-hair" />
      {hours.map((hour) => {
        const wide = hour % 3 === 0;
        const [fromX, fromY] = spotAt(hour, 266);
        const [toX, toY] = spotAt(hour, wide ? 277 : 271);
        const [wordX, wordY] = spotAt(hour, 289);
        return (
          <g key={hour}>
            <path d={`M${fromX} ${fromY}L${toX} ${toY}`} className="orbit-tick" strokeWidth={wide ? 2 : 1} />
            {wide && (
              <text x={wordX} y={wordY + 5} textAnchor="middle" fontSize="15" fontWeight="700">
                {hour}
              </text>
            )}
          </g>
        );
      })}
      <g className="orbit-sun">
        <circle cx={sunX} cy={sunY} r="7" />
        <circle cx={sunX} cy={sunY} r="12.5" fill="none" strokeWidth="4" strokeDasharray="2 7.8" />
      </g>
      <path d={`M${moonX + 4} ${moonY - 10}a10 10 0 1 0 6 14a8 8 0 0 1-6-14z`} className="orbit-moon" />
    </>
  );
}

function Core({ job, used, warning, starting, onGo }: { readonly job: OrbitJob | null; readonly used: number; readonly warning: boolean; readonly starting: boolean; readonly onGo: () => void }) {
  const working = job !== null && isActive(job.state);
  const words = job === null ? "Write a job" : working ? (job.state === "working" ? "Watch it work" : job.when) : startWords(job.state);
  const press = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onGo();
    }
  };
  return (
    <g className={`orbit-core ${starting ? "forge-busy" : ""}`} style={toned(job?.tone ?? 0)} role="button" tabIndex={0} aria-label={job === null ? words : `${words}: ${job.title}`} onClick={onGo} onKeyDown={press}>
      <circle cx="310" cy="310" r="101" fill="url(#orbit-core)" className="orbit-core-ball" />
      {working && job.percent !== null && <circle cx="310" cy="310" r="112" className="orbit-done" pathLength="100" strokeDasharray={`${job.percent} 100`} transform="rotate(-90 310 310)" />}
      {working && job.percent !== null ? (
        <text x="310" y="318" textAnchor="middle" fontSize="50" fontWeight="900" fontStyle="italic">
          {job.percent}%
        </text>
      ) : working ? (
        <path d="M262 304h20l12-26 18 56 14-42 8 12h24" className="orbit-pulse" />
      ) : (
        <path d={job === null ? "M310 262v44M288 284h44" : "M297 262l34 21-34 21z"} className="orbit-play" />
      )}
      <text x="310" y={working ? 345 : 337} textAnchor="middle" fontSize={working ? 16 : 22} fontWeight="900">
        {words}
      </text>
      {!working && (
        <text x="310" y="361" textAnchor="middle" fontSize="15" fontWeight="700">
          {warning ? `${dayHours} hours is the most` : `${used} of ${dayHours} hours`}
        </text>
      )}
    </g>
  );
}

function Planets({ jobs, picked, onPick, onBring }: { readonly jobs: readonly OrbitJob[]; readonly picked: string | null; readonly onPick: (id: string) => void; readonly onBring: (job: string, event: PressEvent) => void }) {
  const [scrolled, setScrolled] = useState(0);
  return (
    <ul className="orbit-planets" aria-label="Your jobs" onScroll={(event) => setScrolled(event.currentTarget.scrollTop)}>
      {jobs.map((job, index) => (
        <li key={job.id} style={{ marginLeft: wheelShift(index - scrolled / rowHeight, jobs.length) }}>
          <button type="button" className="orbit-planet" aria-pressed={job.id === picked} style={toned(job.tone)} title={job.title} onClick={() => onPick(job.id)} onPointerDown={(event) => onBring(job.id, event)}>
            <span className={`orbit-ball ${job.state === "working" ? "orbit-ball-live" : ""}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <b>{job.title}</b>
              <small className={job.state === "waiting" || job.state === "unfinished" ? "orbit-gold" : ""}>{job.when}</small>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Week({ plan, spot, today, tones, onDay }: { readonly plan: JobPlan; readonly spot: PlanSpot; readonly today: PlanSpot; readonly tones: ReadonlyMap<string, number>; readonly onDay: (day: number) => void }) {
  const round = 2 * Math.PI * 18;
  return (
    <div className="orbit-week" role="group" aria-label="The week">
      {dayNames.map((name, index) => {
        const day = dayOf(plan, { week: spot.week, day: index });
        const used = planned(day);
        let before = 0;
        return (
          <button key={name} type="button" className="orbit-day" aria-pressed={index === spot.day} style={{ marginLeft: 30 - (index - 3) ** 2 * 4.5 }} onClick={() => onDay(index)}>
            <svg viewBox="0 0 46 46" aria-hidden="true">
              <circle cx="23" cy="23" r="18" className="orbit-day-track" />
              {day.map((block) => {
                const from = before;
                before += block.hours;
                return <circle key={`${block.job}:${block.start}`} cx="23" cy="23" r="18" fill="none" strokeWidth="7" stroke={`var(--orbit-${tones.get(block.job) ?? 0})`} strokeDasharray={`${(block.hours / dayHours) * round - 1.5} ${round}`} strokeDashoffset={(-from / dayHours) * round} transform="rotate(-90 23 23)" />;
              })}
              {index === today.day && spot.week === today.week && <circle cx="23" cy="23" r="5" className="orbit-comet" />}
            </svg>
            <span>
              <b>{name}</b>
              <small>{hoursWords(used)}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Loop({ week, onWeek }: { readonly week: 0 | 1; readonly onWeek: (week: 0 | 1) => void }) {
  return (
    <div className="orbit-loop" role="group" aria-label="Two weeks, one after the other">
      <svg viewBox="0 0 210 74" aria-hidden="true">
        <path d={loopPath} className="orbit-loop-track" />
        <path d={loopPath} className="orbit-loop-line" />
        <circle r="6" className="orbit-comet orbit-loop-spark" />
      </svg>
      {([0, 1] as const).map((index) => (
        <button key={index} type="button" aria-pressed={week === index} onClick={() => onWeek(index)}>
          Week {index + 1}
        </button>
      ))}
    </div>
  );
}

function Remove({ onRemove }: { readonly onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return sure ? (
    <>
      <button type="button" className={button.compact} onClick={() => setSure(false)}>
        Keep it
      </button>
      <button type="button" className={button.destructive} onClick={onRemove}>
        <Icon name="trash" className="h-4 w-4" />
        Delete it
      </button>
    </>
  ) : (
    <button type="button" className={button.icon} aria-label="Delete this job" title="Delete this job" onClick={() => setSure(true)}>
      <Icon name="trash" className="h-4 w-4" />
    </button>
  );
}

export function JobsOrbit({ jobs, tasks, plan, picked, reading, doing, asking, onPick, onPlan, onStart, onStop, onWatch, onRemove, onWrite, onTalk }: JobsOrbitProps) {
  const now = useNow();
  const today = spotOf(plan, now);
  const [spot, setSpot] = useState<PlanSpot>(today);
  const [draft, setDraft] = useState<DayPlan | null>(null);
  const [warning, setWarning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState<{ readonly job: string; readonly reason: string } | null>(null);
  const [ghost, setGhost] = useState<{ readonly x: number; readonly y: number; readonly tone: number } | null>(null);
  const dial = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const seen = useMemo(() => orbitJobs(jobs, { tasks, plan, reading, now, doing, asking }), [asking, doing, jobs, now, plan, reading, tasks]);
  const byId = useMemo(() => new Map(seen.map((job) => [job.id, job])), [seen]);
  const tones = useMemo(() => new Map(seen.map((job) => [job.id, job.tone])), [seen]);
  const chosen = (picked === null ? undefined : byId.get(picked)) ?? seen.find((job) => isActive(job.state)) ?? seen[0] ?? null;
  const day = draft ?? dayOf(plan, spot);
  const used = planned(day);
  const live = seen.some((job) => job.state === "working");

  const latest = useRef({ day, plan, spot, onPlan });
  latest.current = { day, plan, spot, onPlan };

  const keep = useCallback((next: DayPlan) => {
    const { plan: saved, spot: at, onPlan: save } = latest.current;
    setDraft(null);
    save(withDay(saved, at, next));
  }, []);

  const full = useCallback(() => setWarning(true), []);
  useEffect(() => {
    if (!warning) {
      return;
    }
    const timer = window.setTimeout(() => setWarning(false), warnMs);
    return () => window.clearTimeout(timer);
  }, [warning]);

  const pointAt = useCallback((event: PointerEvent | PressEvent) => {
    const box = dial.current?.getBoundingClientRect();
    if (box === undefined) {
      return { hour: 0, far: Number.POSITIVE_INFINITY };
    }
    const scale = Math.min(box.width, box.height) / 620;
    const x = (event.clientX - box.left - box.width / 2) / scale;
    const y = (event.clientY - box.top - box.height / 2) / scale;
    return { hour: hourAt(x, y), far: Math.hypot(x, y) };
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const held = drag.current;
      if (held === null) {
        return;
      }
      const at = pointAt(event);
      const { day: shown } = latest.current;
      if (held.kind === "bring") {
        held.on ||= Math.hypot(event.clientX - held.x, event.clientY - held.y) > 8;
        if (held.on) {
          setGhost({ x: event.clientX, y: event.clientY, tone: tones.get(held.job) ?? 0 });
        }
        return;
      }
      const from = held.block;
      if (held.kind === "move") {
        held.out = at.far > 300;
      }
      const hoursAsked = Math.max(0.5, halfHour((at.hour - from.start + 24) % 24));
      const room = dayHours - planned(shown) + from.hours;
      const to = held.kind === "move" ? { ...from, start: halfHour(at.hour - held.grip) } : { ...from, hours: Math.min(hoursAsked, room) };
      if (held.kind === "stretch" && hoursAsked > room && hoursAsked < 12) {
        full();
      }
      const next = held.kind === "stretch" && hoursAsked >= 12 ? shown : changedBlock(shown, from, to);
      if (next !== shown) {
        held.block = to;
        latest.current = { ...latest.current, day: next };
        setDraft(next);
      }
    };
    const drop = (event: PointerEvent) => {
      const held = drag.current;
      drag.current = null;
      setGhost(null);
      if (held === null) {
        return;
      }
      const { day: shown, plan: saved, spot: place } = latest.current;
      if (held.kind !== "bring") {
        const next = held.kind === "move" && held.out ? shown.filter((block) => block !== held.block) : shown;
        if (next !== dayOf(saved, place)) {
          keep(next);
        }
        return;
      }
      const at = pointAt(event);
      if (!held.on || at.far < 110 || at.far > 305) {
        return;
      }
      const next = placed(shown, held.job, halfHour(at.hour) % 24);
      if (next === null) {
        full();
      } else {
        keep(next);
      }
    };
    const leave = () => {
      drag.current = null;
      setGhost(null);
      setDraft(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", leave);
    };
  }, [full, keep, pointAt, tones]);

  const grab = (block: JobBlock, event: PressEvent) => {
    event.preventDefault();
    drag.current = { kind: "move", block, grip: pointAt(event).hour - block.start, out: false };
    onPick(block.job);
  };

  const stretch = (block: JobBlock, event: PressEvent) => {
    event.preventDefault();
    event.stopPropagation();
    drag.current = { kind: "stretch", block };
  };

  const keyed = (block: JobBlock, event: KeyboardEvent) => {
    const change = { ArrowRight: { start: block.start + 0.5 }, ArrowLeft: { start: block.start - 0.5 }, ArrowUp: { hours: block.hours + 0.5 }, ArrowDown: { hours: block.hours - 0.5 } }[event.key];
    if (event.key === "Delete" || event.key === "Backspace") {
      keep(day.filter((other) => other !== block));
      return;
    }
    if (change === undefined) {
      return;
    }
    event.preventDefault();
    const to = { ...block, ...change };
    if (fits(day, to, block)) {
      keep(changedBlock(day, block, to));
    } else if (event.key === "ArrowUp") {
      full();
    }
  };

  const planIt = () => {
    const next = chosen === null ? null : firstFree(day, chosen.id);
    if (next === null) {
      full();
    } else {
      keep(next);
    }
  };

  const go = () => {
    if (chosen === null) {
      onWrite();
      return;
    }
    if (isActive(chosen.state)) {
      onWatch();
      return;
    }
    if (starting) {
      return;
    }
    setStarting(true);
    setRefused(null);
    void onStart(chosen.id).then((reason) => {
      setStarting(false);
      setRefused(reason === null ? null : { job: chosen.id, reason });
    });
  };

  const trouble = chosen !== null && refused?.job === chosen.id ? refused.reason : null;
  const clock = hourOf(now);
  const [handX, handY] = spotAt(clock, 158);
  const [tipX, tipY] = spotAt(clock, 262);

  return (
    <section aria-label="Jobs" className={`holo orbit ${live ? "orbit-live" : ""}`}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="holo-aurora absolute -inset-[20%]" />
        <div className="holo-grid absolute inset-0" />
        {stars.map((star) => (
          <span key={star.left + star.top} className="holo-float absolute h-[3px] w-[3px] rounded-full" style={star} />
        ))}
      </div>
      <div className="orbit-page">
        <header className="orbit-top">
          <h2>
            <span className="holo-shine">Jobs</span>
          </h2>
          <button type="button" className={button.secondary} onClick={onTalk}>
            <Icon name="mic" className="h-4 w-4" />
            Talk a job
          </button>
          <button type="button" className={button.primary} onClick={onWrite}>
            <Icon name="prompt" className="h-4 w-4" />
            Write a job
          </button>
        </header>

        <Planets
          jobs={seen}
          picked={chosen?.id ?? null}
          onPick={onPick}
          onBring={(job, event) => {
            if (event.button === 0) {
              drag.current = { kind: "bring", job, x: event.clientX, y: event.clientY, on: false };
            }
          }}
        />

        <div className="orbit-dial">
          <svg ref={dial} viewBox="0 0 620 620" role="group" aria-label={`${dayNames[spot.day]}, ${hoursWords(used)}`}>
            <Face />
            <Breaks day={day} />
            {day.map((block, index) => {
              const job = byId.get(block.job);
              return job === undefined ? null : <Block key={`${block.job}:${index}`} block={block} job={job} index={index} onGrab={(event) => grab(block, event)} onStretch={(event) => stretch(block, event)} onKey={(event) => keyed(block, event)} />;
            })}
            {cells.map((cell) => {
              const share = Math.max(0, Math.min(1, used - cell));
              const from = 12.35 + cell * 4.8;
              return (
                <g key={cell}>
                  <path d={arcPath(from, from + 4.1, 146)} className="orbit-cell" />
                  {share > 0 && <path d={arcPath(from, from + 4.1 * share, 146)} className={`orbit-cell orbit-cell-full ${warning ? "orbit-cell-warn" : ""}`} />}
                </g>
              );
            })}
            {spot.day === today.day && spot.week === today.week && (
              <g className="orbit-hand" aria-hidden="true">
                <path d={`M${handX} ${handY}L${tipX} ${tipY}`} />
                <circle cx={tipX} cy={tipY} r="7" />
              </g>
            )}
            <circle cx="310" cy="310" r="124" className="orbit-dots orbit-turn-back" />
            <Core job={chosen} used={used} warning={warning} starting={starting} onGo={go} />
          </svg>
        </div>

        <Week plan={draft === null ? plan : withDay(plan, spot, draft)} spot={spot} today={today} tones={tones} onDay={(next) => setSpot({ ...spot, day: next })} />

        <footer className="orbit-foot">
          <div className="orbit-bar" style={toned(chosen?.tone ?? 0)}>
            <span className="orbit-ball orbit-ball-small" aria-hidden="true" />
            <p className={trouble !== null || chosen?.state === "waiting" ? "orbit-gold" : ""} title={trouble ?? chosen?.line} aria-live="polite">
              {trouble ?? chosen?.line ?? "Write your first job and VENOM keeps it here"}
            </p>
            {chosen !== null && !isActive(chosen.state) && (
              <>
                <button type="button" className={button.compact} onClick={planIt}>
                  <Icon name="calendar" className="h-4 w-4" />
                  Plan on {dayNames[spot.day]}
                </button>
                <Remove key={chosen.id} onRemove={() => onRemove(chosen.id)} />
              </>
            )}
            {chosen !== null && isActive(chosen.state) && chosen.taskId !== null && (
              <button type="button" className={button.destructive} onClick={() => chosen.taskId !== null && onStop(chosen.taskId)}>
                <Icon name="stop" className="h-4 w-4" />
                Stop
              </button>
            )}
          </div>
          <Loop week={spot.week} onWeek={(week) => setSpot({ ...spot, week })} />
        </footer>
      </div>
      {ghost !== null && <span className="orbit-ball orbit-ghost" style={toned(ghost.tone, { left: ghost.x, top: ghost.y })} aria-hidden="true" />}
    </section>
  );
}
