import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Comprehension, Skill } from "@venom/contracts";
import type { Explored, JobAsk, JobUnderstanding, NewJob } from "../../../shared/bridge.ts";
import { readyKeys, readyPaths, sameEntry, searchesPerJob, withoutFailed, type ExploreRow, type ExploreTab } from "../explore-view.ts";
import { answerWords, canHand, clockWords, jobStamp, latestActivity, steadySure, talkToSend, talkWaiting, thinkDelay, wasPasted, type JobActivity, type JobCard, type TalkLine } from "../jobs-view.ts";
import { button, mark } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { InsideCore, type InsideOrigin, type TalkMode } from "./InsideCore.tsx";
import { JobWrite } from "./JobWrite.tsx";
import { Place } from "./Place.tsx";
import { UnderstoodPill, type PanelSize } from "./UnderstoodCard.tsx";

export interface JobsPlaceProps {
  readonly jobs: readonly JobCard[];
  readonly onSave: (job: NewJob) => void;
  readonly onExplore: (entry: string, job: string, web: boolean) => Promise<Explored>;
  readonly onSkills: () => Promise<readonly Skill[]>;
  readonly onComprehend: (ask: JobAsk) => Promise<JobUnderstanding>;
}

const notesLimit = 20;

function Ring({ percent }: { readonly percent: number }) {
  const span = 138;
  const off = span - (span * Math.max(0, Math.min(100, percent))) / 100;
  return (
    <span className="relative grid h-[52px] w-[52px] shrink-0 place-items-center">
      <svg width="52" height="52" className="-rotate-90">
        <circle cx="26" cy="26" r="22" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="5" />
        <circle cx="26" cy="26" r="22" fill="none" stroke="var(--color-green-500)" strokeWidth="5" strokeLinecap="round" strokeDasharray={span} strokeDashoffset={off} />
      </svg>
      <span className="absolute font-mono text-[12px] font-bold text-green-300">{percent}%</span>
    </span>
  );
}

function Home({ jobs, onWrite, onTalk }: { readonly jobs: readonly JobCard[]; readonly onWrite: () => void; readonly onTalk: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <button type="button" onClick={onWrite} className="glass group relative flex min-h-[220px] flex-col overflow-hidden rounded-panel p-6 text-left transition-[transform,border-color,box-shadow] duration-300 ease-ui hover:-translate-y-0.5 hover:border-green-400/50 hover:shadow-glow">
          <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_80%_0%,rgba(34,229,95,0.16),transparent_70%)]" />
          <span className="tile-green relative mb-4 grid h-11 w-11 place-items-center rounded-[13px]">
            <Icon name="prompt" className="h-[21px] w-[21px]" />
          </span>
          <h2 className="relative text-[26px] font-bold text-ink">Write the job</h2>
          <p className="relative mt-2 max-w-[34ch] text-[14px] text-ink-muted">Type it in your own words. Point VENOM at your files and let it read them.</p>
          <span className="relative mt-auto inline-flex items-center gap-2 self-start rounded-full bg-linear-to-b from-green-300 to-green-600 px-5 py-2.5 text-[15px] font-bold text-on-accent shadow-glow">
            Write
            <Icon name="arrow" className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
          </span>
        </button>

        <button type="button" onClick={onTalk} className="glass group relative flex min-h-[220px] flex-col overflow-hidden rounded-panel p-6 text-left transition-[transform,border-color,box-shadow] duration-300 ease-ui hover:-translate-y-0.5 hover:border-green-400/50">
          <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_80%_0%,rgba(125,166,255,0.16),transparent_70%)]" />
          <span className="absolute top-5 right-6 h-[70px] w-[70px] animate-pulse rounded-full bg-[radial-gradient(circle_at_40%_35%,#bfe0ff,#5aa0ff_55%,#1665e0)] shadow-[0_0_30px_-4px_rgba(90,160,255,0.8)] motion-reduce:animate-none" />
          <span className="mb-4 h-11" aria-hidden="true" />
          <h2 className="relative text-[26px] font-bold text-ink">Talk the job</h2>
          <p className="relative mt-2 max-w-[34ch] text-[14px] text-ink-muted">Just speak. Show VENOM things on your screen while it watches, listens and takes notes.</p>
          <span className="glass relative mt-auto inline-flex items-center gap-2 self-start rounded-full px-5 py-2.5 text-[15px] font-semibold text-ink">
            Talk
            <Icon name="mic" className="h-4 w-4" />
          </span>
        </button>
      </div>

      <section aria-label="Your jobs" className="flex flex-col gap-2.5">
        <div className="hud mx-1 text-green-300">Your jobs</div>
        {jobs.length === 0 ? (
          <div className="glass rounded-panel px-5 py-10 text-center text-[14px] text-ink-muted">No jobs yet. Write one above and VENOM keeps it here.</div>
        ) : (
          jobs.map((job) => (
            <div key={job.id} className="glass flex items-center gap-4 rounded-panel px-5 py-4">
              <Ring percent={job.percent} />
              <div className="flex min-w-0 flex-1 flex-col">
                <h3 className="truncate text-[16px] font-bold text-ink">{job.title}</h3>
                <span className="mt-0.5 font-mono text-[12px] text-ink-muted">
                  {job.moves} {job.moves === 1 ? "move" : "moves"}
                </span>
              </div>
              <span className={job.running ? mark.tag : "font-mono text-[11px] tracking-[0.12em] text-ink-muted uppercase"}>
                {job.running && <span className="led h-1.5 w-1.5" />}
                {job.status}
              </span>
            </div>
          ))
        )}
      </section>
    </div>
  );
}

function TalkWaiting({ onClose }: { readonly onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 backdrop-blur-[3px]" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()} className="glass-strong animate-rise m-4 w-full max-w-[420px] rounded-overlay p-7 text-center">
        <span className="mx-auto mb-5 block h-[92px] w-[92px] animate-pulse rounded-full bg-[radial-gradient(circle_at_40%_35%,#bfe0ff,#5aa0ff_55%,#1665e0)] shadow-[0_0_40px_-6px_rgba(90,160,255,0.8)] motion-reduce:animate-none" />
        <h3 className="text-[19px] font-bold text-ink">{talkWaiting.title}</h3>
        <p className="mx-auto mt-2 max-w-[34ch] text-[14px] text-ink-muted">{talkWaiting.body}</p>
        <button type="button" onClick={onClose} className={`${button.secondary} mt-6`}>
          Got it
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function JobsPlace({ jobs, onSave, onExplore, onSkills, onComprehend }: JobsPlaceProps) {
  const [view, setView] = useState<"home" | "write">("home");
  const [desc, setDesc] = useState("");
  const [entry, setEntry] = useState("");
  const [rows, setRows] = useState<readonly ExploreRow[]>([]);
  const [tab, setTab] = useState<ExploreTab>("all");
  const [web, setWeb] = useState(false);
  const [searches, setSearches] = useState(0);
  const [activity, setActivity] = useState<readonly JobActivity[]>([]);
  const [talking, setTalking] = useState(false);
  const [notes, setNotes] = useState<readonly string[]>([]);
  const [talk, setTalk] = useState<readonly TalkLine[]>([]);
  const [understanding, setUnderstanding] = useState<Comprehension | null>(null);
  const [stamp, setStamp] = useState("");
  const [tried, setTried] = useState("");
  const [pasted, setPasted] = useState(false);
  const thought = useRef<{ readonly job: string; readonly sources: readonly string[]; readonly understanding: Comprehension } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelSize>("small");
  const [origin, setOrigin] = useState<InsideOrigin>({ x: 0, y: 0 });
  const [skills, setSkills] = useState<readonly Skill[]>([]);
  const said = useRef(0);
  const made = useRef(0);
  const session = useRef(0);

  const paths = readyPaths(rows);
  const explored = readyKeys(rows);
  const current = jobStamp(desc, [...paths, ...explored]);
  const fresh = understanding !== null && stamp === current;

  useEffect(() => {
    if (understanding !== null) {
      void onSkills().then(setSkills);
    }
  }, [onSkills, understanding]);

  const note = useCallback((text: string, state: JobActivity["state"]) => {
    const now = new Date();
    setActivity((list) => latestActivity(list, { key: `${now.getTime()}:${text}`, at: clockWords(now), text, state }));
  }, []);

  const change = useCallback((id: string, next: Partial<ExploreRow>) => {
    setRows((list) => list.map((row) => (row.id === id ? { ...row, ...next } : row)));
  }, []);

  const exploreOne = useCallback(
    async (text: string, searching: boolean): Promise<Explored | null> => {
      made.current += 1;
      const id = `row-${made.current}`;
      setRows((list) => [...withoutFailed(list, text), { id, entry: text, state: "working", source: null, reason: null }]);
      note(`Exploring ${text.length > 48 ? `${text.slice(0, 47)}…` : text}`, "now");
      const result = await onExplore(text, desc, searching);
      if (!result.ok) {
        change(id, { state: "trouble", reason: result.reason });
        note("Could not explore one source", "trouble");
        return null;
      }
      change(id, { state: "ready", source: result.source });
      note(result.source.kind === "video" ? `Watched ${result.source.title}` : result.source.kind === "search" ? result.source.detail : `Ready: ${result.source.title}`, "done");
      return result;
    },
    [change, desc, note, onExplore],
  );

  const exploreAll = useCallback(
    async (text: string, searching: boolean) => {
      const mine = session.current;
      const result = await exploreOne(text, searching);
      if (mine !== session.current) {
        return;
      }
      if (result?.ok === true && result.source.kind === "search") {
        setSearches((count) => count + 1);
        await Promise.all(result.source.found.map((found) => exploreOne(found.url, false)));
      }
    },
    [exploreOne],
  );

  const exploreNow = useCallback(() => {
    const text = entry.trim();
    if (text === "" || !canHand(desc) || sameEntry(rows, text)) {
      setEntry("");
      return;
    }
    setEntry("");
    setOrigin({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    setPanel("full");
    void exploreAll(text, web && searches < searchesPerJob);
  }, [desc, entry, exploreAll, rows, searches, web]);

  const line = useCallback((speaker: TalkLine["speaker"], text: string, local = false): TalkLine => {
    said.current += 1;
    return { key: `${said.current}`, speaker, text, local };
  }, []);

  const think = useCallback(
    async (nextNotes: readonly string[], nextTalk: readonly TalkLine[]) => {
      setThinking(true);
      setTrouble(null);
      note("Thinking about the job", "now");
      const mine = session.current;
      const stamped = jobStamp(desc, [...paths, ...explored]);
      setTried(stamped);
      const result = await onComprehend({ job: desc, paths, explored, notes: nextNotes, talk: talkToSend(nextTalk) });
      if (mine !== session.current) {
        return;
      }
      setThinking(false);
      const asked = nextTalk.at(-1)?.speaker === "user";
      if (result.ok) {
        const last = thought.current;
        const sources = [...paths, ...explored];
        const onlyMore = last !== null && last.job === desc.trim() && last.sources.every((source) => sources.includes(source));
        const understood = steadySure(last?.understanding ?? null, result.understanding, onlyMore);
        thought.current = { job: desc.trim(), sources, understanding: understood };
        setUnderstanding(understood);
        setStamp(stamped);
        const reply = result.understanding.reply;
        if (reply !== null && asked) {
          setTalk((list) => [...list, line("venom", reply)]);
        }
        note(`Understood the job · ${understood.sure}% sure`, "done");
        return;
      }
      setTrouble(result.reason);
      if (asked) {
        setTalk((list) => [...list, line("venom", result.reason, true)]);
      }
      note("Could not think the job through", "trouble");
    },
    [desc, explored, line, note, onComprehend, paths],
  );

  const thinkNow = useRef(() => {});
  useEffect(() => {
    thinkNow.current = () => void think(notes, talk);
  }, [notes, talk, think]);

  const wait = view === "write" ? thinkDelay({ desc, current, tried, thinking, pasted }) : null;
  useEffect(() => {
    if (wait === null) {
      return;
    }
    const timer = window.setTimeout(() => thinkNow.current(), wait);
    return () => window.clearTimeout(timer);
  }, [desc, wait]);

  const enter = useCallback(
    (from: InsideOrigin) => {
      if (!canHand(desc)) {
        return;
      }
      setOrigin(from);
      setPanel((size) => (size === "min" ? "small" : size));
      if (!thinking && !fresh) {
        void think(notes, talk);
      }
    },
    [desc, fresh, notes, talk, think, thinking],
  );

  const send = useCallback(
    (text: string, mode: TalkMode) => {
      if (thinking) {
        return;
      }
      const nextNotes = mode === "add" ? [...notes, text].slice(-notesLimit) : notes;
      const nextTalk = [...talk, line("user", mode === "add" ? `Add this: ${text}` : text)];
      setNotes(nextNotes);
      setTalk(nextTalk);
      void think(nextNotes, nextTalk);
    },
    [line, notes, talk, think, thinking],
  );

  const save = useCallback(() => {
    if (!canHand(desc)) {
      return;
    }
    const files = paths.map((path) => ({ name: path.split(/[\\/]/u).pop() ?? path, path, kind: "other" as const }));
    const folder = rows.find((row) => row.source?.kind === "folder")?.source?.ref ?? null;
    const links = rows.flatMap((row) => (row.state === "ready" && row.source !== null && (row.source.kind === "video" || row.source.kind === "page") ? [`Explored: ${row.source.ref}`] : []));
    onSave({ description: desc, folder, files, notes: [...notes, ...links].slice(-notesLimit), understanding: fresh ? understanding : null });
    setDesc("");
    setEntry("");
    setRows([]);
    setSearches(0);
    setActivity([]);
    setNotes([]);
    setTalk([]);
    setUnderstanding(null);
    setStamp("");
    setTried("");
    thought.current = null;
    setThinking(false);
    session.current += 1;
    setTrouble(null);
    setPanel("small");
    setView("home");
  }, [desc, fresh, notes, onSave, paths, rows, understanding]);

  if (view === "write") {
    return (
      <>
        <JobWrite
          desc={desc}
          onDesc={(text) => {
            setPasted(wasPasted(desc, text));
            setDesc(text);
          }}
          rows={rows}
          entry={entry}
          onEntry={setEntry}
          tab={tab}
          onTab={setTab}
          web={web}
          onWeb={setWeb}
          searches={searches}
          onExplore={exploreNow}
          onRemove={(id) => setRows((list) => list.filter((row) => row.id !== id))}
          activity={activity}
          understanding={canHand(desc) ? understanding : null}
          thinking={thinking}
          trouble={trouble}
          panel={panel}
          onPanel={setPanel}
          onAsk={(text) => send(text, "ask")}
          onRetry={() => void think(notes, talk)}
          onThink={() => {
            if (fresh) {
              setPanel("full");
              return;
            }
            void think(notes, talk);
          }}
          onInside={enter}
          onBack={() => setView("home")}
          onSave={save}
        />
        {panel === "min" && <UnderstoodPill understanding={canHand(desc) ? understanding : null} thinking={thinking} onOpen={() => setPanel("small")} />}
        {panel === "full" && (
          <InsideCore
            origin={origin}
            understanding={understanding}
            thinking={thinking}
            trouble={trouble}
            rows={rows}
            skills={skills}
            talk={talk}
            onSend={send}
            onAnswer={(question, choice) => send(answerWords(question, choice), "ask")}
            onRetry={() => void think(notes, talk)}
            onMinimize={() => setPanel("min")}
            onClose={() => setPanel("small")}
          />
        )}
      </>
    );
  }

  return (
    <>
      <Place title="Jobs" icon="list" eyebrow="VENOM" width="wide">
        <Home jobs={jobs} onWrite={() => setView("write")} onTalk={() => setTalking(true)} />
      </Place>
      {talking && <TalkWaiting onClose={() => setTalking(false)} />}
    </>
  );
}
