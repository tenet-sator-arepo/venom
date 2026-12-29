import type { HowTo, Task } from "@venom/contracts";
import { useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { savedFrom } from "../howtos-state.ts";
import { sinceWords } from "../move-words.ts";
import type { HowTosState } from "../use-howtos.ts";
import { button } from "../ui.ts";
import { kindIcon, looksOf } from "./howto-looks.ts";
import { HowToShelves } from "./HowToShelves.tsx";
import { Icon } from "./Icon.tsx";
import { TellMe } from "./TellMe.tsx";
import { Trouble } from "./Trouble.tsx";

function StepSwitch({ on, onToggle }: { readonly on: boolean; readonly onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      title={on ? "Step by step: VENOM asks before each step" : "Go step by step: VENOM asks before each step"}
      className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-2.5 transition-colors duration-200 ease-ui ${on ? "pill-on" : "glass text-ink-muted hover:text-ink"}`}
    >
      <span
        className={`relative h-5 w-9 rounded-full transition-[background] duration-300 ${
          on
            ? "bg-linear-to-b from-[#5dff95] to-[#13b94a] shadow-[inset_0_1px_1px_rgba(255,255,255,0.5)]"
            : "bg-white/[0.1] shadow-[inset_0_2px_3px_rgba(0,0,0,0.45)] light:bg-[#0b140f]/[0.12] light:shadow-[inset_0_2px_3px_rgba(20,60,35,0.18)]"
        }`}
      >
        <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-linear-to-b from-[#ffffff] to-[#dfe8e2] shadow-[0_1px_3px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-ui ${on ? "translate-x-4" : ""}`} />
      </span>
      <span className="hud text-[9.5px]">Steps</span>
    </button>
  );
}

function ApplyButton({ busy, stepwise, onApply }: { readonly busy: boolean; readonly stepwise: boolean; readonly onApply: () => void }) {
  return (
    <button type="button" disabled={busy} onClick={onApply} title={stepwise ? "Apply, asking before each step" : "Apply this how-to"} className={`${button.primary} min-w-0 flex-1`}>
      <Icon name="play" className="h-3.5 w-3.5" />
      {busy ? "Starting…" : "Apply"}
    </button>
  );
}

interface Applying {
  readonly busy: boolean;
  readonly stepwise: boolean;
  onStepwise(): void;
  onApply(): void;
}

function NoteBox({ initial, onSave, onCancel }: { readonly initial: string; readonly onSave: (note: string | null) => Promise<void>; readonly onCancel: () => void }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const cleaned = text.replace(/\s+/gu, " ").trim();

  async function save(note: string | null) {
    setBusy(true);
    await onSave(note);
    setBusy(false);
  }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void save(cleaned === "" ? null : cleaned);
    } else if (event.key === "Escape") {
      onCancel();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKey}
        autoFocus
        rows={2}
        maxLength={300}
        placeholder="When you reach this step, do this instead…"
        className="well w-full resize-none rounded-[14px] px-3 py-2 text-[13.5px] text-ink outline-none placeholder:text-ink-muted focus:border-status-wait/80"
      />
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={busy} onClick={() => void save(cleaned === "" ? null : cleaned)} className={button.gateApprove}>
          <Icon name="check" className="h-3.5 w-3.5" />
          Save note
        </button>
        {initial !== "" && (
          <button type="button" disabled={busy} onClick={() => void save(null)} className={button.mini}>
            Remove
          </button>
        )}
        <button type="button" onClick={onCancel} className={button.mini}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Sheet({ howto, state, run, onClose }: { readonly howto: HowTo; readonly state: HowTosState; readonly run: Applying; readonly onClose: () => void }) {
  const { glyph, hue } = looksOf(howto);
  const [editing, setEditing] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(howto.name);
  const [forgetting, setForgetting] = useState(false);

  async function rename() {
    const cleaned = name.replace(/\s+/gu, " ").trim();
    if (cleaned !== "" && cleaned !== howto.name && (await state.change(howto.id, { name: cleaned.slice(0, 60) }))) {
      setNaming(false);
    } else if (cleaned === howto.name) {
      setNaming(false);
    }
  }

  async function forget() {
    if (await state.forget(howto.id)) {
      onClose();
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[3px] light:bg-[#0b140f]/20" onClick={onClose}>
      <aside onClick={(event) => event.stopPropagation()} aria-label={howto.name} className="m-3 flex border border-green-400/25 bg-[#050a07f5] shadow-[0_24px_60px_-20px_#000,0_0_40px_-12px_rgba(34,229,95,0.45)] light:border-[#0b140f]/10 light:bg-[#fbfefc] w-full max-w-[460px] animate-rise flex-col gap-5 overflow-y-auto rounded-[24px] p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[14px] border border-white/10 bg-linear-to-br ${hue} text-ink`}>
              <Icon name={glyph} className="h-5 w-5" />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="hud text-[9px] text-green-300/80">{howto.steps.length} steps</span>
              {naming ? (
                <input
                  value={name}
                  autoFocus
                  maxLength={60}
                  onChange={(event) => setName(event.target.value)}
                  onBlur={() => void rename()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      void rename();
                    } else if (event.key === "Escape") {
                      setName(howto.name);
                      setNaming(false);
                    }
                  }}
                  className="well rounded-[10px] px-2 py-0.5 text-[17px] font-semibold text-ink outline-none focus:border-green-400/70"
                />
              ) : (
                <button type="button" onClick={() => setNaming(true)} title="Rename" className="truncate text-left text-[18px] font-semibold text-ink hover:text-green-300">
                  {howto.name}
                </button>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} className={button.icon} aria-label="Close">
            <Icon name="cross" className="h-4 w-4" />
          </button>
        </div>
        {state.failure !== null && <Trouble reason={state.failure} />}
        <ol className="flex flex-col">
          {howto.steps.map((step, index) => (
            <li key={step.number} className="relative flex gap-3 pb-4 last:pb-0">
              {index < howto.steps.length - 1 && <span className="absolute top-9 bottom-0 left-[17px] w-px bg-linear-to-b from-green-400/45 to-green-400/5" />}
              <span className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full border ${step.note !== null ? "border-status-wait/60 bg-status-wait/10 text-status-wait" : "tile-green border-transparent"}`}>
                <Icon name={kindIcon[step.kind]} className="h-3.5 w-3.5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1.5">
                <p className="text-[13.5px] leading-snug text-ink">{step.said}</p>
                {editing === step.number ? (
                  <NoteBox
                    initial={step.note ?? ""}
                    onCancel={() => setEditing(null)}
                    onSave={async (note) => {
                      if (await state.note(howto.id, step.number, note)) {
                        setEditing(null);
                      }
                    }}
                  />
                ) : step.note !== null ? (
                  <button type="button" onClick={() => setEditing(step.number)} className="flex items-start gap-2 rounded-[12px] border border-status-wait/40 bg-status-wait/[0.08] px-3 py-2.5 text-left text-[12.5px] leading-snug text-status-wait transition-colors hover:border-status-wait/70">
                    <Icon name="pencil" className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>{step.note}</span>
                  </button>
                ) : (
                  <button type="button" onClick={() => setEditing(step.number)} className="flex items-center gap-1.5 self-start rounded-full border border-dashed border-line-strong px-2.5 py-1 text-[11.5px] text-ink-faint transition-colors hover:border-green-400/50 hover:text-green-300">
                    <Icon name="pencil" className="h-3 w-3" />
                    Note
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-auto flex items-center gap-2 border-t border-line-subtle pt-4">
          {forgetting ? (
            <>
              <span className="flex-1 text-[12.5px] text-ink-muted">Forget this how-to for good?</span>
              <button type="button" onClick={() => setForgetting(false)} className={button.gateCancel}>
                Keep it
              </button>
              <button type="button" onClick={() => void forget()} className="glossy-red inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-bold transition-[filter] duration-200 ease-ui hover:brightness-110">
                <Icon name="trash" className="h-4 w-4" />
                Forget
              </button>
            </>
          ) : (
            <>
              <ApplyButton busy={run.busy} stepwise={run.stepwise} onApply={run.onApply} />
              <StepSwitch on={run.stepwise} onToggle={run.onStepwise} />
              <button type="button" onClick={() => setNaming(true)} className={button.icon} aria-label="Rename">
                <Icon name="pencil" className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setForgetting(true)} className={`${button.icon} hover:border-red-500/50 hover:text-red-400`} aria-label="Forget">
                <Icon name="trash" className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function Jobs({ jobs, state, now, onClose }: { readonly jobs: readonly Task[]; readonly state: HowTosState; readonly now: number; readonly onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[3px] light:bg-[#0b140f]/20" onClick={onClose}>
      <aside onClick={(event) => event.stopPropagation()} aria-label="Save a job" className="m-3 flex border border-green-400/25 bg-[#050a07f5] shadow-[0_24px_60px_-20px_#000,0_0_40px_-12px_rgba(34,229,95,0.45)] light:border-[#0b140f]/10 light:bg-[#fbfefc] w-full max-w-[460px] animate-rise flex-col gap-4 overflow-y-auto rounded-[24px] p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="hud text-[9px] text-green-300/80">Save a job</span>
            <span className="text-[18px] font-semibold text-ink">Jobs VENOM finished</span>
          </div>
          <button type="button" onClick={onClose} className={button.icon} aria-label="Close">
            <Icon name="cross" className="h-4 w-4" />
          </button>
        </div>
        {state.failure !== null && <Trouble reason={state.failure} />}
        {jobs.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-ink-muted">Ask VENOM to do something on your computer. Finished jobs show up here.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {jobs.map((job) => {
              const saved = savedFrom(state.howtos, job.id);
              const saving = state.saving.has(job.id);
              return (
                <li key={job.id} className="glass flex items-center gap-3 rounded-[16px] p-3">
                  <span className="tile-green grid h-10 w-10 shrink-0 place-items-center rounded-[12px]">
                    <Icon name="list" className="h-4 w-4" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[13.5px] font-medium text-ink first-letter:uppercase" title={job.request_text}>
                      {job.request_text}
                    </span>
                    <span className="text-[11.5px] text-ink-faint">
                      {job.moves} {job.moves === 1 ? "move" : "moves"} · {sinceWords(job.updated_at, now)}
                    </span>
                  </div>
                  {saved !== null ? (
                    <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-green-300">
                      <Icon name="check" className="h-3.5 w-3.5" />
                      Saved
                    </span>
                  ) : (
                    <button type="button" disabled={saving} onClick={() => void state.save(job.id)} className={button.compact}>
                      <Icon name="sparkle" className="h-3.5 w-3.5" />
                      {saving ? "Saving…" : "Save"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>,
    document.body,
  );
}

export interface HowTosProps {
  readonly state: HowTosState;
  readonly jobs: readonly Task[];
  readonly shown: boolean;
  readonly onApplied: () => void;
}

export function HowTos({ state, jobs, shown, onApplied }: HowTosProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [stepwise, setStepwise] = useState<ReadonlySet<string>>(new Set());
  const [teaching, setTeaching] = useState<"tell" | "job" | null>(null);
  const open = state.howtos.find((howto) => howto.id === openId) ?? null;

  function run(howto: HowTo): Applying {
    const on = stepwise.has(howto.id);
    return {
      busy: state.applying.has(howto.id),
      stepwise: on,
      onStepwise: () =>
        setStepwise((current) => {
          const next = new Set(current);
          if (on) {
            next.delete(howto.id);
          } else {
            next.add(howto.id);
          }
          return next;
        }),
      onApply: () =>
        void state.apply(howto.id, on).then((started) => {
          if (started) {
            setOpenId(null);
            onApplied();
          }
        }),
    };
  }

  async function forgetAll(howtos: readonly HowTo[]) {
    for (const { id } of howtos) {
      if (!(await state.forget(id))) {
        return;
      }
    }
  }

  return (
    <>
      {shown && state.failure !== null && open === null && teaching === null && <Trouble reason={state.failure} />}
      <HowToShelves
        howtos={state.howtos}
        loaded={state.loaded}
        shown={shown}
        run={run}
        onOpen={(howto) => setOpenId(howto.id)}
        onPin={(howto) => void state.change(howto.id, { pinned: !howto.pinned })}
        onForget={(howto) => void state.forget(howto.id)}
        onForgetAll={forgetAll}
        onTell={() => setTeaching("tell")}
        onSave={() => setTeaching("job")}
      />
      {shown && open !== null && <Sheet key={open.id} howto={open} state={state} run={run(open)} onClose={() => setOpenId(null)} />}
      {shown && teaching === "job" && <Jobs jobs={jobs} state={state} now={Date.now()} onClose={() => setTeaching(null)} />}
      {shown && teaching === "tell" && <TellMe state={state} onClose={() => setTeaching(null)} />}
    </>
  );
}
