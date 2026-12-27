import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Task } from "@venom/contracts";
import type { Job } from "../../../shared/bridge.ts";
import type { BuildPaper, BuildPlan, BuildView } from "../../../shared/build-view.ts";
import { copyWeek, dayFrom, dayKey, dayMinutes, dayPlan, emptyDays, fillDays, lengthWords, mondayOf, monthDays, openAt, plannedMinutes, putDay, queueLimit, queueMinutes, ruledDays, takeOut, withDay, type DayRule, type JobCalendar } from "../../../shared/job-calendar.ts";
import { button } from "../ui.ts";
import { isActive, shortName, startWords, worldJobs, type WorldJob, type WorldPlace } from "../world-view.ts";
import { WorldScene, type WorldHit } from "../world-scene.ts";
import { Icon } from "./Icon.tsx";
import { JobGrow } from "./JobGrow.tsx";
import { JobLive } from "./JobLive.tsx";
import { JobPlan } from "./JobPlan.tsx";
import { JobStand } from "./JobStand.tsx";
import "../world.css";

export interface JobsWorldProps {
  readonly jobs: readonly Job[];
  readonly tasks: ReadonlyMap<string, Task>;
  readonly builds: readonly BuildView[];
  readonly calendar: JobCalendar;
  readonly picked: string | null;
  readonly reading: ReadonlySet<string>;
  readonly doing: (taskId: string) => string | null;
  readonly asking: (taskId: string) => boolean;
  readonly onPick: (id: string) => void;
  readonly onCalendar: (calendar: JobCalendar) => void;
  readonly onStart: (id: string) => Promise<string | null>;
  readonly onStop: (taskId: string) => void;
  readonly onBuildStop: (id: string) => void;
  readonly onBuildOpen: (id: string, what: BuildPaper) => void;
  readonly onGuide: (id: string) => void;
  readonly onAdd: (id: string, words: string) => Promise<string | null>;
  readonly onIdea: (id: string, what: string, yes: boolean) => Promise<string | null>;
  readonly onFront: (id: string, front: boolean) => void;
  readonly onReadPlan: (id: string) => Promise<BuildPlan | null>;
  readonly onWatch: () => void;
  readonly onRemove: (id: string) => void;
  readonly onWrite: () => void;
  readonly onTalk: () => void;
}

interface Choice {
  readonly key: string;
  readonly words: string;
  readonly on?: boolean;
  readonly hue?: string;
  readonly press: () => void;
}

const places: readonly { readonly id: WorldPlace; readonly name: string; readonly drawn: ReactNode }[] = [
  { id: "city", name: "All jobs", drawn: <path d="M4 28V14l7-3v17M11 28V5l9-3v26M20 28V12l8 3v13M2 28h28M14 9h3M14 14h3M14 19h3" /> },
  { id: "queue", name: "Queue", drawn: <path d="M16 16C12 8 3 9 3 16s9 8 13 0 13-7 13 0-9 8-13 0z" /> },
  { id: "week", name: "Week", drawn: <path d="M3 28V16h3v12M8 28V9h3v19M13 28V13h3v15M18 28V5h3v23M23 28V11h3v17M2 28h28" /> },
  { id: "month", name: "Month", drawn: <path d="M16 4l13 7-13 7L3 11zM3 16l13 7 13-7M3 21l13 7 13-7" /> },
];
const lengths = [15, 30, 60, 120, dayMinutes] as const;
const fullDay = "5 hours is the most for one day";
const sayMs = 2400;
const clockMs = 30_000;

const hued = (hue: string): CSSProperties => ({ "--hue": hue }) as CSSProperties;

function Row({ label, choices }: { readonly label: string; readonly choices: readonly Choice[] }) {
  return (
    <div className="world-glass world-row" role="group" aria-label={label}>
      {choices.map(({ key, words, on, hue, press }) => (
        <button key={key} type="button" aria-pressed={on} style={hue === undefined ? undefined : hued(hue)} onClick={press}>
          {hue !== undefined && <i aria-hidden="true" />}
          {words}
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
        Delete it
      </button>
    </>
  ) : (
    <button type="button" className={button.icon} aria-label="Delete this job" title="Delete this job" onClick={() => setSure(true)}>
      <Icon name="trash" className="h-4 w-4" />
    </button>
  );
}

function Side({ job, starting, onStart, onStop, onWatch, onOpen, onGuide, onAdd, onIdea, onFront, onPlan, onRemove }: { readonly job: WorldJob; readonly starting: boolean; readonly onStart: () => void; readonly onStop: () => void; readonly onWatch: () => void; readonly onOpen: (what: BuildPaper) => void; readonly onGuide: () => void; readonly onAdd: (words: string) => Promise<string | null>; readonly onIdea: (what: string, yes: boolean) => Promise<string | null>; readonly onFront: (front: boolean) => void; readonly onPlan: () => void; readonly onRemove: () => void }) {
  const active = isActive(job.state);
  return (
    <aside className="world-glass world-side" style={hued(job.color)} aria-label={job.title}>
      <h3>{job.title}</h3>
      <p>{job.when}</p>
      <div className="world-built" role="progressbar" aria-valuenow={job.percent} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${job.percent}%` }} />
      </div>
      <p className="world-line-now" title={job.line} aria-live="polite">
        {job.line}
      </p>
      {job.stand !== null && job.state !== "ready" && job.state !== "done" && <JobStand stand={job.stand} working={job.live !== null} />}
      {job.live !== null && <JobLive live={job.live} onFront={onFront} />}
      <JobGrow key={job.id} ideas={job.ideas} open={job.papers} onAdd={onAdd} onIdea={onIdea} />
      {job.remarks.length > 0 && (
        <>
          <h4>What remains, outside VENOM</h4>
          <ul>
            {job.remarks.map((remark) => (
              <li key={remark.what}>
                <span>
                  <b>{remark.what}</b>
                  <small>{remark.why}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {job.parts.length > 0 && (
        <>
          <h4>The parts</h4>
          <ul>
            {job.parts.map((part) => (
              <li key={part.name} title={part.result}>
                <span>{part.name}</span>
                <span className="tabular-nums">
                  {part.done}/{part.total}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="world-acts">
        {job.need !== null && (
          <button type="button" className={button.primary} onClick={onGuide}>
            Get the {job.need.name}
          </button>
        )}
        {!active && !(job.state === "done" && job.papers) && (
          <button type="button" className={button.primary} disabled={starting} onClick={onStart}>
            {startWords(job.state, job.planned)}
          </button>
        )}
        {active && job.taskId !== null && (
          <button type="button" className={button.compact} onClick={onWatch}>
            Watch it work
          </button>
        )}
        {(job.state === "working" || (job.state === "waiting" && job.taskId === null) || (active && job.taskId !== null)) && (
          <button type="button" className={button.destructive} onClick={onStop}>
            <Icon name="stop" className="h-4 w-4" />
            Stop
          </button>
        )}
        {job.papers && (
          <>
            <button type="button" className={button.compact} onClick={onPlan}>
              Read the plan
            </button>
            <button type="button" className={button.compact} onClick={() => onOpen("plan")}>
              What it understood
            </button>
            <button type="button" className={button.compact} onClick={() => onOpen("folder")}>
              Open the project
            </button>
          </>
        )}
        {!active && <Remove key={job.id} onRemove={onRemove} />}
      </div>
    </aside>
  );
}

export function JobsWorld({ jobs, tasks, builds, calendar, picked, reading, doing, asking, onPick, onCalendar, onStart, onStop, onBuildStop, onBuildOpen, onGuide, onAdd, onIdea, onFront, onReadPlan, onWatch, onRemove, onWrite, onTalk }: JobsWorldProps) {
  const [place, setPlace] = useState<WorldPlace>("city");
  const [now, setNow] = useState(() => new Date());
  const [length, setLength] = useState<number>(dayMinutes);
  const [week, setWeek] = useState(0);
  const [month, setMonth] = useState(0);
  const [stop, setStop] = useState(0);
  const [said, setSaid] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [theme, setTheme] = useState(() => document.documentElement.dataset["theme"]);
  const [flat, setFlat] = useState(false);
  const [reads, setReads] = useState<string | null>(null);
  const planning = useRef<ReadonlySet<string>>(new Set());
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const scene = useRef<WorldScene | null>(null);
  const stroke = useRef<{ readonly days: Set<string>; readonly taking: boolean } | null>(null);
  const seen = useMemo(() => worldJobs(jobs, { tasks, builds, calendar, reading, now, doing, asking }), [asking, builds, calendar, doing, jobs, now, reading, tasks]);
  const chosen = seen.find((job) => job.id === picked) ?? seen.find((job) => job.need !== null) ?? seen.find((job) => isActive(job.state)) ?? seen[0] ?? null;
  const shownPlan = seen.find((job) => job.id === reads && job.papers);
  const today = dayKey(now);
  const needing = seen.filter((job) => job.need !== null);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(new Date()), clockMs);
    const watch = new MutationObserver(() => setTheme(document.documentElement.dataset["theme"]));
    watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => {
      window.clearInterval(clock);
      watch.disconnect();
    };
  }, []);

  useEffect(() => {
    if (said === null) {
      return;
    }
    const timer = window.setTimeout(() => setSaid(null), sayMs);
    return () => window.clearTimeout(timer);
  }, [said]);

  useEffect(() => {
    const ready = builds.find((view) => view.state === "ready" && view.parts.length > 0 && planning.current.has(view.job));
    planning.current = new Set(builds.filter((view) => view.state === "planning" || view.state === "asking").map((view) => view.job));
    if (ready !== undefined) {
      onPick(ready.job);
      setReads(ready.job);
    }
  }, [builds, onPick]);

  const pick = (hit: WorldHit) => {
    if (hit.need !== undefined) {
      onGuide(hit.need);
    } else if (hit.job !== undefined) {
      onPick(hit.job);
    } else if (hit.stop !== undefined) {
      setStop(hit.stop);
    }
  };

  const paint = ({ day, start, minute = openAt }: WorldHit, first: boolean) => {
    if (day === undefined || chosen === null || (!first && (place === "week" || stroke.current === null))) {
      return;
    }
    const plan = dayPlan(calendar, day);
    if (first) {
      stroke.current = { days: new Set(), taking: place === "month" && plan.some((block) => block.job === chosen.id) };
    }
    const held = stroke.current;
    if (held === null || held.days.has(dayKey(day))) {
      return;
    }
    held.days.add(dayKey(day));
    if (day < dayFrom(now)) {
      setSaid("That day is over");
      return;
    }
    const next =
      place === "week" && start !== undefined ? plan.filter((block) => block.start !== start)
      : held.taking ? takeOut(plan, chosen.id)
      : putDay(plan, chosen.id, length, place === "month" || length === dayMinutes ? null : Math.max(openAt, Math.round((minute - length / 2) / 15) * 15));
    if (next === null) {
      setSaid(plannedMinutes(plan) >= dayMinutes ? fullDay : "Another job is there");
      return;
    }
    onCalendar(withDay(calendar, day, next));
  };

  const touch = useRef({ pick, paint });
  touch.current = { pick, paint };

  useEffect(() => {
    if (canvas.current === null || labels.current === null) {
      return;
    }
    try {
      const made = new WorldScene(canvas.current, labels.current, { pick: (hit) => touch.current.pick(hit), paint: (hit, first) => touch.current.paint(hit, first) });
      scene.current = made;
      return () => {
        scene.current = null;
        made.close();
      };
    } catch {
      setFlat(true);
      return;
    }
  }, []);

  const sight = useMemo(() => JSON.stringify([place, seen.map(({ id, title, color, floors, built, state, when, need, remarks }) => [id, title, color, floors, built, state, when, need?.name, remarks.length]), chosen?.id, stop, calendar, today, week, month, theme]), [calendar, chosen?.id, month, place, seen, stop, theme, today, week]);
  const shown = useRef({ place, jobs: seen, picked: chosen?.id ?? null, stop, calendar, today: now, week, month });
  shown.current = { place, jobs: seen, picked: chosen?.id ?? null, stop, calendar, today: now, week, month };
  useEffect(() => scene.current?.show(shown.current), [sight]);

  const rule = useCallback(
    (kind: DayRule) => {
      if (chosen === null) {
        return;
      }
      const dates = place === "week" ? Array.from({ length: 7 }, (_, index) => dayFrom(mondayOf(now, week), index)) : monthDays(now, month);
      const { calendar: filled, full } = fillDays(calendar, ruledDays(kind, dates, now), chosen.id, length);
      onCalendar(filled);
      setSaid(full > 0 ? `${full} ${full === 1 ? "day was" : "days were"} already full` : kind === "done" ? "Every work day until it is done" : null);
    },
    [calendar, chosen, length, month, now, onCalendar, place, week],
  );

  const start = (id: string | undefined) => {
    if (id !== undefined && !starting) {
      setStarting(true);
      void onStart(id).then((reason) => {
        setStarting(false);
        setSaid(reason);
      });
    }
  };

  const chips: Choice[] = seen.map((job) => ({ key: job.id, words: shortName(job.title), on: job.id === chosen?.id, hue: job.color, press: () => onPick(job.id) }));
  const { queue } = calendar;
  const at = Math.min(stop, queue.length - 1);
  const swap = (by: number) => {
    const one = queue[at];
    const two = queue[at + by];
    if (one !== undefined && two !== undefined) {
      onCalendar({ ...calendar, queue: queue.map((item, index) => (index === at ? two : index === at + by ? one : item)) });
      setStop(at + by);
    }
  };
  const add = (job: WorldJob) => {
    if (queue.length >= queueLimit) {
      setSaid(`${queueLimit} jobs in one queue is the most`);
      return;
    }
    onCalendar({ ...calendar, queue: [...queue, { job: job.id, minutes: 30 }] });
    setStop(queue.length);
  };
  const total = queue.reduce((sum, item) => sum + item.minutes, 0);
  const monday = mondayOf(now, week);
  const monthOf = new Date(now.getFullYear(), now.getMonth() + month, 1);
  const dates = (date: Date) => date.toLocaleDateString("en", { day: "numeric", month: "long" });
  const under = {
    city: seen.length === 0 ? "Write your first job" : `${seen.filter((job) => job.state !== "done").length} not finished yet`,
    queue: queue.length === 0 ? "Add jobs to run one after another" : `${queue.length} in a row, ${lengthWords(total)}${calendar.round ? ", then again" : ""}`,
    week: `${dates(monday)} to ${dates(dayFrom(monday, 6))}`,
    month: monthOf.toLocaleDateString("en", { month: "long", year: "numeric" }),
  }[place];
  const move = (by: number) => (place === "week" ? setWeek(Math.max(0, week + by)) : setMonth(Math.max(0, month + by)));

  return (
    <section aria-label="Jobs" className="world">
      <canvas ref={canvas} />
      <div ref={labels} className="world-tags" />
      <header className="world-top">
        <div className="mr-auto">
          <h2>{places.find(({ id }) => id === place)?.name}</h2>
          <p>{flat ? "This computer cannot draw the 3D view. Every button still works." : under}</p>
        </div>
        {needing[0] !== undefined && (
          <button type="button" className={`${button.compact} world-bell`} onClick={() => needing[0] !== undefined && onGuide(needing[0].id)}>
            <Icon name="bell" className="h-4 w-4" />
            {needing.length === 1 ? "1 key needed" : `${needing.length} keys needed`}
          </button>
        )}
        <button type="button" className={button.secondary} onClick={onTalk}>
          <Icon name="mic" className="h-4 w-4" />
          Talk a job
        </button>
        <button type="button" className={button.primary} onClick={onWrite}>
          <Icon name="prompt" className="h-4 w-4" />
          Write a job
        </button>
      </header>
      <nav className="world-nav" aria-label="Places">
        {places.map(({ id, name, drawn }) => (
          <button key={id} type="button" className="world-glass" aria-pressed={id === place} onClick={() => setPlace(id)}>
            <svg viewBox="0 0 32 32" aria-hidden="true">
              {drawn}
            </svg>
            {name}
          </button>
        ))}
      </nav>
      {place === "city" && chosen !== null && (
        <Side
          job={chosen}
          starting={starting}
          onStart={() => start(chosen.id)}
          onStop={() => (chosen.taskId === null ? onBuildStop(chosen.id) : onStop(chosen.taskId))}
          onWatch={onWatch}
          onOpen={(what) => onBuildOpen(chosen.id, what)}
          onGuide={() => onGuide(chosen.id)}
          onAdd={(words) => onAdd(chosen.id, words)}
          onIdea={(what, yes) => onIdea(chosen.id, what, yes)}
          onFront={(front) => onFront(chosen.id, front)}
          onPlan={() => setReads(chosen.id)}
          onRemove={() => onRemove(chosen.id)}
        />
      )}
      {shownPlan !== undefined && (
        <JobPlan
          job={shownPlan}
          starting={starting}
          onRead={() => onReadPlan(shownPlan.id)}
          onAdd={(words) => onAdd(shownPlan.id, words)}
          onIdea={(what, yes) => onIdea(shownPlan.id, what, yes)}
          onStart={() => {
            setReads(null);
            start(shownPlan.id);
          }}
          onClose={() => setReads(null)}
        />
      )}
      {said !== null && (
        <p className="world-glass world-say" role="status">
          {said}
        </p>
      )}
      <div className="world-dock">
        {place === "queue" ? (
          <>
            {queue.length > 0 && (
              <>
                <Row
                  label="The queue"
                  choices={[
                    { key: "go", words: calendar.going ? "Stop the queue" : "Start the queue", on: calendar.going, press: () => onCalendar({ ...calendar, going: !calendar.going }) },
                    { key: "round", words: "Go around again", on: calendar.round, press: () => onCalendar({ ...calendar, round: !calendar.round }) },
                  ]}
                />
                <Row
                  label="This one"
                  choices={[
                    { key: "left", words: "Earlier", press: () => swap(-1) },
                    { key: "right", words: "Later", press: () => swap(1) },
                    { key: "out", words: "Take out", press: () => onCalendar({ ...calendar, queue: queue.filter((_, index) => index !== at), going: calendar.going && queue.length > 1 }) },
                  ]}
                />
                <Row label="How long" choices={queueMinutes.map((minutes) => ({ key: String(minutes), words: lengthWords(minutes), on: queue[at]?.minutes === minutes, press: () => onCalendar({ ...calendar, queue: queue.map((item, index) => (index === at ? { ...item, minutes } : item)) }) }))} />
              </>
            )}
            {seen.length > 0 && <Row label="Add a job" choices={seen.map((job) => ({ key: job.id, words: `+ ${shortName(job.title)}`, hue: job.color, press: () => add(job) }))} />}
          </>
        ) : (
          chips.length > 0 && <Row label="Jobs" choices={chips} />
        )}
        {(place === "week" || place === "month") && (
          <>
            <Row label="How long" choices={lengths.map((minutes) => ({ key: String(minutes), words: minutes === dayMinutes ? "Whole day" : lengthWords(minutes), on: minutes === length, press: () => setLength(minutes) }))} />
            <Row
              label="Fill"
              choices={[
                ...(place === "week" ? [{ key: "every", words: "Every day", press: () => rule("every") }] : [{ key: "done", words: "Until it is done", press: () => rule("done") }]),
                { key: "work", words: "Mon to Fri", press: () => rule("work") },
                place === "week"
                  ? {
                      key: "copy",
                      words: "Same next week",
                      press: () => {
                        onCalendar(copyWeek(calendar, monday, now));
                        setWeek(week + 1);
                      },
                    }
                  : { key: "second", words: "Every 2nd week", press: () => rule("second") },
                { key: "empty", words: "Empty", press: () => onCalendar(emptyDays(calendar, place === "week" ? Array.from({ length: 7 }, (_, index) => dayFrom(monday, index)) : monthDays(now, month), now)) },
              ]}
            />
            <Row
              label="Move"
              choices={[
                { key: "back", words: "Back", press: () => move(-1) },
                { key: "next", words: "Next", press: () => move(1) },
              ]}
            />
          </>
        )}
      </div>
    </section>
  );
}
