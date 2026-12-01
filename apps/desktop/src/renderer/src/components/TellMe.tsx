import { howToLimits, type TaughtHowTo, type TaughtLine, type TaughtStep } from "@venom/contracts";
import { useState, type KeyboardEvent } from "react";
import { askedBack, readyToKeep, toldSoFar } from "../howtos-state.ts";
import type { HowTosState } from "../use-howtos.ts";
import { EyeButton, SlideToConfirm } from "./Decision.tsx";
import { Emblem } from "./Emblem.tsx";
import { kindIcon, looksOf } from "./howto-looks.ts";
import { Icon } from "./Icon.tsx";
import { Chip, Popup } from "./TaskFold.tsx";
import { Trouble } from "./Trouble.tsx";

function SendButton({ label, busy, disabled, onSend }: { readonly label: string; readonly busy: boolean; readonly disabled: boolean; readonly onSend: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={busy || disabled}
      onClick={onSend}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-linear-to-b from-green-400 to-green-600 text-on-accent shadow-[0_0_22px_-4px_rgba(31,242,92,0.9)] transition-[filter,transform,opacity] duration-200 ease-ui hover:brightness-110 active:scale-[0.96] disabled:opacity-45"
    >
      {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/25 border-t-black/80" /> : <Icon name="send" className="h-4 w-4" />}
    </button>
  );
}

interface BoxProps {
  readonly value: string;
  readonly placeholder: string;
  readonly label: string;
  readonly tall?: boolean;
  readonly busy: boolean;
  readonly onChange: (value: string) => void;
  readonly onSend: () => void;
}

function Box({ value, placeholder, label, tall = false, busy, onChange, onSend }: BoxProps) {
  const empty = value.trim() === "";

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !empty && !busy) {
      event.preventDefault();
      onSend();
    }
  }

  return (
    <div className={`flex gap-2 rounded-[22px] border border-green-400/30 bg-black/50 p-2 pl-4 shadow-[inset_0_1px_12px_rgba(0,0,0,0.6),0_0_30px_-18px_rgba(31,242,92,0.9)] transition-colors duration-200 ease-ui focus-within:border-green-400/60 ${tall ? "items-end" : "items-center"}`}>
      <textarea
        value={value}
        autoFocus
        rows={tall ? 5 : 1}
        maxLength={howToLimits.told}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKey}
        className="max-h-60 min-w-0 flex-1 resize-none bg-transparent py-2 text-[14.5px] leading-relaxed text-ink outline-none field-sizing-content placeholder:text-ink-faint"
      />
      <SendButton label={label} busy={busy} disabled={empty} onSend={onSend} />
    </div>
  );
}

function Line({ line }: { readonly line: TaughtLine }) {
  if (line.speaker === "user") {
    return <p className="ml-auto max-w-[85%] rounded-[18px] rounded-tr-md border border-line-strong bg-linear-to-br from-white/[0.07] to-white/[0.02] px-3.5 py-2.5 text-[14px] whitespace-pre-wrap break-words text-ink">{line.text}</p>;
  }
  return (
    <div className="flex items-start gap-2.5">
      <Emblem size={28} alive={false} />
      <p className="max-w-[85%] rounded-[18px] rounded-tl-md border border-status-wait/40 bg-status-wait/[0.06] px-3.5 py-2.5 text-[14px] break-words text-ink shadow-[0_0_24px_-12px_rgba(242,196,109,0.8)]">{line.text}</p>
    </div>
  );
}

function Path({ steps, faded }: { readonly steps: readonly TaughtStep[]; readonly faded: boolean }) {
  const shown = steps.slice(0, 7);
  return (
    <div className={`flex min-w-0 items-center ${faded ? "opacity-45" : ""}`}>
      {shown.map((step, index) => (
        <span key={`${index}-${step.said}`} className="flex items-center">
          {index > 0 && <span className="h-px w-3 bg-green-400/35 sm:w-4" />}
          <span title={step.said} className="grid h-8 w-8 place-items-center rounded-full border border-green-400/40 bg-black/50 text-green-300/90 shadow-[0_0_14px_-4px_rgba(31,242,92,0.8)]">
            <Icon name={kindIcon[step.kind]} className="h-3.5 w-3.5" />
          </span>
        </span>
      ))}
      {steps.length > shown.length && <span className="tabular ml-1.5 text-[11px] text-ink-faint">+{steps.length - shown.length}</span>}
    </div>
  );
}

interface DraftProps {
  readonly draft: TaughtHowTo;
  readonly name: string;
  readonly asking: boolean;
  readonly onName: (name: string) => void;
}

function Draft({ draft, name, asking, onName }: DraftProps) {
  const [open, setOpen] = useState(false);
  const { glyph, hue } = looksOf({ name: name || (draft.name ?? ""), app: draft.app });

  return (
    <section aria-label="VENOM's draft" className="relative flex flex-col gap-4 overflow-hidden rounded-[22px] border border-green-400/30 bg-linear-to-br from-green-400/[0.08] via-white/[0.02] to-transparent p-4 shadow-[0_0_40px_-20px_rgba(31,242,92,0.9)]">
      <span aria-hidden="true" className="pointer-events-none absolute -top-14 -right-10 h-36 w-36 rounded-full bg-green-500/[0.14] blur-3xl" />
      <div className="relative flex items-center gap-3">
        <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[14px] border border-white/10 bg-linear-to-br ${hue} text-ink`}>
          <Icon name={glyph} className="h-5 w-5" />
        </span>
        <label className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="hud text-[9px] text-green-300/80">Name</span>
          <span className="flex items-center gap-2">
            <input
              value={name}
              maxLength={howToLimits.name}
              disabled={asking}
              placeholder="Name it"
              onChange={(event) => onName(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-ink outline-none placeholder:text-ink-faint disabled:text-ink-muted"
            />
            <Icon name="pencil" className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
          </span>
        </label>
      </div>
      {draft.steps.length > 0 && (
        <div className="relative flex items-center justify-between gap-3">
          <Path steps={draft.steps} faded={asking} />
          <EyeButton label={open ? "Hide the steps" : "See the steps"} onSee={() => setOpen((shown) => !shown)} />
        </div>
      )}
      {open && (
        <ol className="relative flex flex-col gap-3 border-t border-line-subtle pt-4">
          {draft.steps.map((step, index) => (
            <li key={`${index}-${step.said}`} className="flex items-start gap-3">
              <span className="tabular grid h-6 w-6 shrink-0 place-items-center rounded-full border border-green-400/35 text-[11px] font-semibold text-green-300">{index + 1}</span>
              <Icon name={kindIcon[step.kind]} className="mt-1 h-3.5 w-3.5 shrink-0 text-green-300/80" />
              <span className="pt-0.5 text-[14px] leading-snug text-ink">{step.said}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Thinking() {
  return (
    <div className="flex items-center gap-2.5" aria-live="polite">
      <Emblem size={28} alive />
      <span className="animate-pulse text-[13px] text-green-300/90">Turning it into steps</span>
    </div>
  );
}

export function TellMe({ state, onClose }: { readonly state: HowTosState; readonly onClose: () => void }) {
  const [said, setSaid] = useState<readonly TaughtLine[]>([]);
  const [draft, setDraft] = useState<TaughtHowTo | null>(null);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [named, setNamed] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const asking = draft !== null && draft.question !== null;
  const kept = readyToKeep(draft, name);

  async function send() {
    const next = toldSoFar(said, text);
    if (next === said || thinking) {
      return;
    }
    setThinking(true);
    setFailure(null);
    const result = await state.teach(next, draft);
    setThinking(false);
    if (!result.ok) {
      setFailure(result.reason);
      return;
    }
    setSaid(askedBack(next, result.draft));
    setDraft(result.draft);
    setText("");
    if (!named) {
      setName(result.draft.name ?? "");
    }
  }

  async function keep() {
    if (kept === null) {
      return;
    }
    setKeeping(true);
    setFailure(null);
    const result = await state.keepTaught(kept);
    setKeeping(false);
    if (result.ok) {
      onClose();
    } else {
      setFailure(result.reason);
    }
  }

  return (
    <Popup
      title="Tell me"
      {...(draft === null ? { subtitle: "Type it the way you would tell a friend." } : {})}
      chips={
        <Chip className="border-green-400/35 bg-green-400/[0.08] text-green-300" icon="keyboard">
          New how-to
        </Chip>
      }
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        {said.map((line, index) => (
          <Line key={`${index}-${line.speaker}`} line={line} />
        ))}
        {draft !== null && (draft.steps.length > 0 || !asking) && (
          <Draft
            draft={draft}
            name={name}
            asking={asking}
            onName={(value) => {
              setName(value);
              setNamed(true);
            }}
          />
        )}
        {thinking && <Thinking />}
        {failure !== null && <Trouble reason={failure} />}
        {draft === null ? (
          <Box tall value={text} busy={thinking} label="Send to VENOM" placeholder="open calculator, do 25 times 4, press enter and copy the answer" onChange={setText} onSend={() => void send()} />
        ) : asking ? (
          <Box value={text} busy={thinking} label="Answer VENOM" placeholder="Answer VENOM" onChange={setText} onSend={() => void send()} />
        ) : (
          <>
            <Box value={text} busy={thinking} label="Change it" placeholder="Change anything? Just say it" onChange={setText} onSend={() => void send()} />
            <div className="flex items-center pt-1">
              <SlideToConfirm label="Slide to save" busyLabel="Saving" icon="check" busy={keeping} disabled={kept === null || thinking} onConfirm={() => void keep()} />
            </div>
          </>
        )}
      </div>
    </Popup>
  );
}
