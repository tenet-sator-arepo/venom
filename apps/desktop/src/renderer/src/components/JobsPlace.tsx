import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Comprehension } from "@venom/contracts";
import type { FindResult, FoundFile, JobAsk, JobUnderstanding, NewJob, ReadResult } from "../../../shared/bridge.ts";
import { answerWords, canHand, clockWords, jobStamp, latestActivity, talkToSend, talkWaiting, type JobActivity, type JobCard, type ReadCard, type TalkLine } from "../jobs-view.ts";
import { button, mark } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { InsideCore, type InsideOrigin, type TalkMode } from "./InsideCore.tsx";
import { JobWrite } from "./JobWrite.tsx";
import { Place } from "./Place.tsx";

export interface JobsPlaceProps {
  readonly jobs: readonly JobCard[];
  readonly onSave: (job: NewJob) => void;
  readonly onFind: (folder: string) => Promise<FindResult>;
  readonly onRead: (path: string) => Promise<ReadResult>;
  readonly onComprehend: (ask: JobAsk) => Promise<JobUnderstanding>;
}

const notesLimit = 20;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

export function JobsPlace({ jobs, onSave, onFind, onRead, onComprehend }: JobsPlaceProps) {
  const [view, setView] = useState<"home" | "write">("home");
  const [desc, setDesc] = useState("");
  const [folder, setFolder] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<FindResult | null>(null);
  const [cards, setCards] = useState<readonly ReadCard[]>([]);
  const [reading, setReading] = useState(false);
  const [activity, setActivity] = useState<readonly JobActivity[]>([]);
  const [talking, setTalking] = useState(false);
  const [notes, setNotes] = useState<readonly string[]>([]);
  const [talk, setTalk] = useState<readonly TalkLine[]>([]);
  const [understanding, setUnderstanding] = useState<Comprehension | null>(null);
  const [stamp, setStamp] = useState("");
  const [thinking, setThinking] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [inside, setInside] = useState<InsideOrigin | null>(null);
  const said = useRef(0);

  const paths = found !== null && found.ok ? found.files.map((file) => file.path) : [];
  const current = jobStamp(desc, paths);
  const fresh = understanding !== null && stamp === current;

  const note = useCallback((text: string, state: JobActivity["state"]) => {
    const now = new Date();
    setActivity((list) => latestActivity(list, { key: `${now.getTime()}:${text}`, at: clockWords(now), text, state }));
  }, []);

  const find = useCallback(async () => {
    if (folder.trim() === "" || finding) {
      return;
    }
    setFinding(true);
    setFound(null);
    setCards([]);
    note(`Looking for ${folder.trim()}`, "now");
    const [result] = await Promise.all([onFind(folder), wait(900)]);
    setFound(result);
    setFinding(false);
    if (result.ok) {
      note(`Found ${result.files.length} ${result.files.length === 1 ? "file" : "files"} in ${result.folder.split(/[\\/]/).pop() ?? result.folder}`, "done");
    } else {
      note("Could not find that folder", "trouble");
    }
  }, [folder, finding, note, onFind]);

  const readOne = useCallback(
    async (file: FoundFile) => {
      setReading(true);
      note(`Reading ${file.name}`, "now");
      const [result] = await Promise.all([onRead(file.path), wait(900)]);
      setCards((prev) => [...prev.filter((card) => card.name !== file.name), { key: `${file.path}:${Date.now()}`, name: file.name, result }]);
      note(result.ok ? `Understood ${file.name}` : `Could not read ${file.name}`, result.ok ? "done" : "trouble");
      setReading(false);
    },
    [note, onRead],
  );

  const readAll = useCallback(async () => {
    if (found === null || !found.ok) {
      return;
    }
    for (const file of found.files) {
      await readOne(file);
    }
  }, [found, readOne]);

  const line = useCallback((speaker: TalkLine["speaker"], text: string, local = false): TalkLine => {
    said.current += 1;
    return { key: `${said.current}`, speaker, text, local };
  }, []);

  const think = useCallback(
    async (nextNotes: readonly string[], nextTalk: readonly TalkLine[]) => {
      setThinking(true);
      setTrouble(null);
      note("Thinking about the job", "now");
      const stamped = jobStamp(desc, paths);
      const result = await onComprehend({ job: desc, paths, notes: nextNotes, talk: talkToSend(nextTalk) });
      setThinking(false);
      const asked = nextTalk.at(-1)?.speaker === "user";
      if (result.ok) {
        setUnderstanding(result.understanding);
        setStamp(stamped);
        const reply = result.understanding.reply;
        if (reply !== null && asked) {
          setTalk((list) => [...list, line("venom", reply)]);
        }
        note(`Understood the job · ${result.understanding.sure}% sure`, "done");
        return;
      }
      setTrouble(result.reason);
      if (asked) {
        setTalk((list) => [...list, line("venom", result.reason, true)]);
      }
      note("Could not think the job through", "trouble");
    },
    [desc, line, note, onComprehend, paths],
  );

  const enter = useCallback(
    (origin: InsideOrigin) => {
      if (!canHand(desc)) {
        return;
      }
      setInside(origin);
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
    const files = found !== null && found.ok ? found.files.map((file) => ({ name: file.name, path: file.path, kind: file.kind })) : [];
    onSave({ description: desc, folder: folder.trim() === "" ? null : folder.trim(), files, notes, understanding: fresh ? understanding : null });
    setDesc("");
    setFolder("");
    setFound(null);
    setCards([]);
    setActivity([]);
    setNotes([]);
    setTalk([]);
    setUnderstanding(null);
    setStamp("");
    setTrouble(null);
    setView("home");
  }, [desc, folder, found, fresh, notes, onSave, understanding]);

  if (view === "write") {
    return (
      <>
        <JobWrite
          desc={desc}
          onDesc={setDesc}
          folder={folder}
          onFolder={setFolder}
          finding={finding}
          found={found}
          reading={reading}
          cards={cards}
          activity={activity}
          sure={fresh ? understanding.sure : null}
          thinking={thinking}
          onInside={enter}
          onFind={() => void find()}
          onRead={(file) => {
            if (!reading) {
              void readOne(file);
            }
          }}
          onReadAll={() => {
            if (!reading) {
              void readAll();
            }
          }}
          onBack={() => setView("home")}
          onSave={save}
        />
        {inside !== null && (
          <InsideCore
            origin={inside}
            understanding={understanding}
            thinking={thinking}
            trouble={trouble}
            notes={notes}
            talk={talk}
            onSend={send}
            onAnswer={(question, choice) => send(answerWords(question, choice), "ask")}
            onRetry={() => void think(notes, talk)}
            onClose={() => setInside(null)}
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
