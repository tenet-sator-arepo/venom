import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import type { FindResult, FoundFile, NewJob, ReadResult } from "../../../shared/bridge.ts";
import { bytesWords, canHand, talkWaiting, type JobCard } from "../jobs-view.ts";
import { button, field, mark } from "../ui.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { Place } from "./Place.tsx";

export interface JobsPlaceProps {
  readonly jobs: readonly JobCard[];
  readonly onSave: (job: NewJob) => void;
  readonly onFind: (folder: string) => Promise<FindResult>;
  readonly onRead: (path: string) => Promise<ReadResult>;
}

interface ReadCard {
  readonly key: string;
  readonly name: string;
  readonly result: ReadResult;
}

const kindIcon: Record<FoundFile["kind"], IconName> = {
  image: "screen",
  video: "play",
  doc: "file",
  other: "file",
};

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

function CardHead({ icon, title, hint }: { readonly icon: IconName; readonly title: string; readonly hint?: string }) {
  return (
    <div className="mb-4 flex items-center gap-3.5">
      <span className="tile-green grid h-10 w-10 shrink-0 place-items-center rounded-[12px]">
        <Icon name={icon} className="h-[18px] w-[18px]" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="text-[18px] font-bold text-ink">{title}</h3>
        {hint !== undefined && <p className={field.hint}>{hint}</p>}
      </div>
    </div>
  );
}

function Scan({ folder }: { readonly folder: string }) {
  return (
    <div className="jobscan">
      <div className="jobscan-grid" />
      <div className="jobscan-rays" />
      <div className="jobscan-blue" />
      <div className="jobscan-bloom" />
      <div className="jobscan-cap">
        <span className="led h-2 w-2" />
        Looking in {folder || "your folders"}…
      </div>
    </div>
  );
}

function Found({ result, reading, onRead, onReadAll }: { readonly result: FindResult; readonly reading: boolean; readonly onRead: (file: FoundFile) => void; readonly onReadAll: () => void }) {
  if (!result.ok) {
    return (
      <div className="glass flex items-start gap-3 rounded-panel px-5 py-4 text-[13.5px] text-status-wait">
        <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{result.reason}</span>
      </div>
    );
  }
  if (result.files.length === 0) {
    return <div className="glass rounded-panel px-5 py-8 text-center text-[14px] text-ink-muted">VENOM looked, but found no files there.</div>;
  }
  return (
    <section className="glass rounded-panel p-5">
      <div className="mb-3 flex items-center gap-3">
        <span className="tile-green grid h-9 w-9 shrink-0 place-items-center rounded-[11px]">
          <Icon name="check" className="h-[17px] w-[17px]" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="text-[16px] font-bold text-ink">
            VENOM found {result.files.length} {result.files.length === 1 ? "thing" : "things"}
          </h3>
          <p className="truncate font-mono text-[11.5px] text-ink-muted">{result.folder}</p>
        </div>
        <button type="button" disabled={reading} onClick={onReadAll} className={`${button.primary} h-9 px-4 text-[13px]`}>
          <Icon name="eye" className="h-4 w-4" />
          Read all
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {result.files.map((file) => (
          <li key={file.path} className="well flex items-center gap-3 rounded-2xl px-3.5 py-2.5">
            <span className="glass grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-ink">
              <Icon name={kindIcon[file.kind]} className="h-[17px] w-[17px]" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-semibold text-ink">{file.name}</span>
              <span className="truncate font-mono text-[11px] text-ink-muted">{bytesWords(file.bytes)}</span>
            </span>
            <button type="button" disabled={reading} onClick={() => onRead(file)} className={`${button.secondary} h-9 px-4 text-[13px]`}>
              Read
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function See({ reading, label, eclipseKey, cards }: { readonly reading: boolean; readonly label: string; readonly eclipseKey: number; readonly cards: readonly ReadCard[] }) {
  return (
    <section className="glass rounded-panel p-5">
      <CardHead icon="eye" title="How VENOM sees it" hint="Its understanding rises out of the eclipse as it reads." />
      <div className="jobsee">
        <div className="jobsee-stars" />
        {reading && (
          <>
            <div key={eclipseKey} className="jobeclipse">
              <div className="jobeclipse-rays" />
              <div className="jobeclipse-sun" />
              <div className="jobeclipse-moon" />
              <div className="jobeclipse-corona" />
            </div>
            <div className="jobeclipse-label">{label}</div>
          </>
        )}
        {cards.length === 0 && !reading && <div className="jobsee-hint">Hit Read, and watch VENOM take it in.</div>}
        <div className="jobsee-cards">
          {cards.map((card) => (
            <div key={card.key} className="jobcard">
              <div className="mb-1.5 flex items-center gap-2.5">
                <Icon name={card.result.ok ? kindIcon[card.result.sense.kind] : "warning"} className={`h-4 w-4 shrink-0 ${card.result.ok ? "text-green-300" : "text-status-wait"}`} />
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{card.name}</span>
                {card.result.ok ? (
                  <span className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] text-green-300 uppercase">
                    <Icon name="check" className="h-3.5 w-3.5" />
                    Understood
                  </span>
                ) : (
                  <span className="font-mono text-[10px] tracking-[0.12em] text-status-wait uppercase">Couldn't read</span>
                )}
              </div>
              {card.result.ok ? (
                <p className="text-[13.5px] leading-snug text-ink">
                  <span className="text-green-300">{card.result.sense.parts}.</span> {card.result.sense.snippet}
                </p>
              ) : (
                <p className="text-[13.5px] leading-snug text-ink-muted">{card.result.reason}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface WriteBodyProps {
  readonly desc: string;
  readonly onDesc: (text: string) => void;
  readonly folder: string;
  readonly onFolder: (text: string) => void;
  readonly finding: boolean;
  readonly found: FindResult | null;
  readonly reading: boolean;
  readonly label: string;
  readonly eclipseKey: number;
  readonly cards: readonly ReadCard[];
  readonly onFind: () => void;
  readonly onRead: (file: FoundFile) => void;
  readonly onReadAll: () => void;
}

function WriteBody(props: WriteBodyProps) {
  const { desc, onDesc, folder, onFolder, finding, found, reading, label, eclipseKey, cards, onFind, onRead, onReadAll } = props;
  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4">
      <section className="glass rounded-panel p-6">
        <CardHead icon="prompt" title="Describe the job" />
        <textarea className={field.input} rows={5} value={desc} onChange={(event) => onDesc(event.target.value)} />
      </section>

      <section className="glass rounded-panel p-6">
        <CardHead icon="search" title="Point VENOM at your files" />
        <div className="flex items-center gap-2.5">
          <input
            className={field.text}
            value={folder}
            onChange={(event) => onFolder(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onFind();
              }
            }}
          />
          <button type="button" disabled={folder.trim() === "" || finding} onClick={onFind} className={`${button.primary} shrink-0`}>
            <Icon name="search" className="h-4 w-4" />
            Find
          </button>
        </div>
      </section>

      {finding && <Scan folder={folder} />}
      {!finding && found !== null && <Found result={found} reading={reading} onRead={onRead} onReadAll={onReadAll} />}
      {!finding && found !== null && found.ok && found.files.length > 0 && <See reading={reading} label={label} eclipseKey={eclipseKey} cards={cards} />}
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

export function JobsPlace({ jobs, onSave, onFind, onRead }: JobsPlaceProps) {
  const [view, setView] = useState<"home" | "write">("home");
  const [desc, setDesc] = useState("");
  const [folder, setFolder] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<FindResult | null>(null);
  const [cards, setCards] = useState<readonly ReadCard[]>([]);
  const [reading, setReading] = useState(false);
  const [label, setLabel] = useState("");
  const [eclipseKey, setEclipseKey] = useState(0);
  const [talking, setTalking] = useState(false);

  const find = useCallback(async () => {
    if (folder.trim() === "" || finding) {
      return;
    }
    setFinding(true);
    setFound(null);
    setCards([]);
    const [result] = await Promise.all([onFind(folder), wait(1200)]);
    setFound(result);
    setFinding(false);
  }, [folder, finding, onFind]);

  const readOne = useCallback(
    async (file: FoundFile) => {
      setReading(true);
      setEclipseKey((key) => key + 1);
      setLabel(`Reading ${file.name}`);
      const [result] = await Promise.all([onRead(file.path), wait(1600)]);
      setCards((prev) => [...prev, { key: `${file.path}:${Date.now()}`, name: file.name, result }]);
      setLabel("");
      setReading(false);
    },
    [onRead],
  );

  const readAll = useCallback(async () => {
    if (found === null || !found.ok) {
      return;
    }
    for (const file of found.files) {
      await readOne(file);
    }
  }, [found, readOne]);

  const save = useCallback(() => {
    if (!canHand(desc)) {
      return;
    }
    const files = found !== null && found.ok ? found.files.map((file) => ({ name: file.name, path: file.path, kind: file.kind })) : [];
    onSave({ description: desc, folder: folder.trim() === "" ? null : folder.trim(), files });
    setDesc("");
    setFolder("");
    setFound(null);
    setCards([]);
    setView("home");
  }, [desc, folder, found, onSave]);

  if (view === "write") {
    return (
      <Place
        title="Place a job"
        icon="list"
        eyebrow="VENOM · JOBS"
        width="wide"
        actions={
          <>
            <button type="button" onClick={() => setView("home")} className={button.ghost}>
              <Icon name="back" className="h-4 w-4" />
              Back
            </button>
            <button type="button" disabled={!canHand(desc)} onClick={save} className={button.primary}>
              <Icon name="send" className="h-4 w-4" />
              Hand it to VENOM
            </button>
          </>
        }
      >
        <WriteBody
          desc={desc}
          onDesc={setDesc}
          folder={folder}
          onFolder={setFolder}
          finding={finding}
          found={found}
          reading={reading}
          label={label}
          eclipseKey={eclipseKey}
          cards={cards}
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
        />
      </Place>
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
