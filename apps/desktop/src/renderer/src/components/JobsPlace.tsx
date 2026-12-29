import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Comprehension, Skill, Task } from "@venom/contracts";
import type { Explored, Job, JobAsk, JobUnderstanding, NewJob } from "../../../shared/bridge.ts";
import type { JobCalendar } from "../../../shared/job-calendar.ts";
import { readyKeys, readyPaths, sameEntry, searchesPerJob, withoutFailed, type ExploreRow, type ExploreTab } from "../explore-view.ts";
import { addedWords, answerWords, canHand, clockWords, jobStamp, keptWords, latestActivity, steadySure, talkToSend, talkWaiting, thinkDelay, wasPasted, type JobActivity, type TalkLine } from "../jobs-view.ts";
import type { BuildPaper, BuildPlan, BuildView } from "../../../shared/build-view.ts";
import { button } from "../ui.ts";
import { InsideCore, type InsideOrigin, type TalkMode } from "./InsideCore.tsx";
import { JobsWorld } from "./JobsWorld.tsx";
import { JobWrite } from "./JobWrite.tsx";
import { UnderstoodPill, type PanelSize } from "./UnderstoodCard.tsx";

export interface JobsPlaceProps {
  readonly shown: boolean;
  readonly jobs: readonly Job[];
  readonly tasks: ReadonlyMap<string, Task>;
  readonly plan: JobCalendar;
  readonly builds: readonly BuildView[];
  readonly onBuildStop: (id: string) => void;
  readonly onGuide: (id: string) => void;
  readonly onAdd: (id: string, words: string) => Promise<string | null>;
  readonly onIdea: (id: string, what: string, yes: boolean) => Promise<string | null>;
  readonly onFront: (id: string, front: boolean) => void;
  readonly onShow: (id: string) => void;
  readonly onReadPlan: (id: string) => Promise<BuildPlan | null>;
  readonly onBuildOpen: (id: string, what: BuildPaper) => void;
  readonly doing: (taskId: string) => string | null;
  readonly asking: (taskId: string) => boolean;
  readonly onPlan: (plan: JobCalendar) => void;
  readonly onStart: (id: string) => Promise<string | null>;
  readonly onStop: (taskId: string) => void;
  readonly onWatch: () => void;
  readonly onRemove: (id: string) => void;
  readonly onSave: (job: NewJob) => Promise<Job | null>;
  readonly onUnderstood: (id: string, understanding: Comprehension) => Promise<void>;
  readonly onExplore: (entry: string, job: string, web: boolean) => Promise<Explored>;
  readonly onSkills: () => Promise<readonly Skill[]>;
  readonly onComprehend: (ask: JobAsk) => Promise<JobUnderstanding>;
}

const notesLimit = 20;
const notSaved = "VENOM could not save this job. Your words are still here, try again.";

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

export function JobsPlace({ shown, jobs, tasks, plan, builds, onBuildStop, onGuide, onAdd, onIdea, onFront, onShow, onReadPlan, onBuildOpen, doing, asking, onPlan, onStart, onStop, onWatch, onRemove, onSave, onUnderstood, onExplore, onSkills, onComprehend }: JobsPlaceProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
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
  const going = useRef<{ readonly stamp: string; readonly answer: Promise<JobUnderstanding> } | null>(null);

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
      const answer = onComprehend({ job: desc, paths, explored, notes: nextNotes, talk: talkToSend(nextTalk) });
      going.current = { stamp: stamped, answer };
      const result = await answer;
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
      const nextTalk = [...talk, line("user", mode === "add" ? addedWords(text) : text)];
      setNotes(nextNotes);
      setTalk(nextTalk);
      void think(nextNotes, nextTalk);
    },
    [line, notes, talk, think, thinking],
  );

  const finishReading = useCallback(
    async (id: string, answer: Promise<JobUnderstanding>) => {
      setReading((ids) => new Set(ids).add(id));
      const result = await answer.catch(() => null);
      if (result?.ok === true) {
        await onUnderstood(id, result.understanding);
      }
      setReading((ids) => new Set([...ids].filter((other) => other !== id)));
    },
    [onUnderstood],
  );

  const save = useCallback(async () => {
    if (!canHand(desc) || saving) {
      return;
    }
    const files = paths.map((path) => ({ name: path.split(/[\\/]/u).pop() ?? path, path, kind: "other" as const }));
    const folder = rows.find((row) => row.source?.kind === "folder")?.source?.ref ?? null;
    const links = rows.flatMap((row) => (row.state === "ready" && row.source !== null && (row.source.kind === "video" || row.source.kind === "page") ? [{ name: row.source.name, ref: row.source.ref }] : []));
    const known = thought.current?.job === desc.trim() ? understanding : null;
    const asked = { job: desc, paths, explored, notes, talk: talkToSend(talk) };
    const underway = thinking && going.current?.stamp === current ? going.current.answer : null;
    setSaving(true);
    const saved = await onSave({ description: desc, folder, files, notes: keptWords(talk, notesLimit), links, understanding: known });
    setSaving(false);
    if (saved === null) {
      setTrouble(notSaved);
      note(notSaved, "trouble");
      return;
    }
    if (!fresh) {
      void finishReading(saved.id, underway ?? onComprehend(asked));
    }
    setPicked(saved.id);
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
  }, [current, desc, explored, finishReading, fresh, note, notes, onComprehend, onSave, paths, rows, saving, talk, thinking, understanding]);

  const world = (
    <JobsWorld
      shown={shown && view === "home"}
      jobs={jobs}
      tasks={tasks}
      builds={builds}
      calendar={plan}
      picked={picked}
      reading={reading}
      doing={doing}
      asking={asking}
      onPick={setPicked}
      onCalendar={onPlan}
      onBuildStop={onBuildStop}
      onBuildOpen={onBuildOpen}
      onFront={onFront}
      onShow={onShow}
      onReadPlan={onReadPlan}
      onGuide={onGuide}
      onAdd={onAdd}
      onIdea={onIdea}
      onStart={onStart}
      onStop={onStop}
      onWatch={onWatch}
      onRemove={onRemove}
      onWrite={() => setView("write")}
      onTalk={() => setTalking(true)}
    />
  );

  if (view === "write") {
    return (
      <>
        {world}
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
          onSave={() => void save()}
        />
        {shown && panel === "min" && <UnderstoodPill understanding={canHand(desc) ? understanding : null} thinking={thinking} onOpen={() => setPanel("small")} />}
        {shown && panel === "full" && (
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
      {world}
      {shown && talking && <TalkWaiting onClose={() => setTalking(false)} />}
    </>
  );
}
