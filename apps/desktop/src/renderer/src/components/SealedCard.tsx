import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import type { SealedAsk } from "../../../shared/bridge.ts";
import { Icon, type IconName } from "./Icon.tsx";

const sealedShowMs = 1600;
const tickMs = 250;
const longest = 256;

const titles: Record<SealedAsk["kind"], string> = {
  password: "Password",
  code: "Code",
  pin: "PIN",
};

const lit = "shadow-[0_0_0_1.5px_rgba(77,255,138,0.9),0_0_22px_-4px_rgba(34,229,95,0.9)]";
const well = "bg-[#020604] light:bg-[#f1f7f3]";

export interface SealedCardProps {
  readonly ask: SealedAsk | null;
  readonly onSeal: (secret: string | null) => Promise<boolean>;
}

export interface Sealing {
  readonly shown: SealedAsk | null;
  readonly value: string;
  readonly sealed: boolean;
  readonly coded: boolean;
  readonly seconds: number;
  readonly share: number;
  readonly input: RefObject<HTMLInputElement | null>;
  typed(event: ChangeEvent<HTMLInputElement>): void;
  seal(): void;
  keep(): void;
  key(event: KeyboardEvent<HTMLElement>): void;
}

function cleaned(kind: SealedAsk["kind"], typed: string, digits: number | null): string {
  const kept = kind === "password" ? typed : typed.replace(/\s+/g, "");
  return kept.slice(0, digits ?? longest);
}

export function useSealing(ask: SealedAsk | null, onSeal: (secret: string | null) => Promise<boolean>): Sealing {
  const [kept, setKept] = useState<SealedAsk | null>(null);
  const [value, setValue] = useState("");
  const [sealed, setSealed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<HTMLInputElement>(null);
  const shown = ask ?? (sealed ? kept : null);

  useEffect(() => {
    setValue("");
    if (ask === null) {
      return;
    }
    setKept(ask);
    setSealed(false);
    input.current?.focus();
  }, [ask]);

  useEffect(() => {
    if (ask === null) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), tickMs);
    return () => window.clearInterval(timer);
  }, [ask]);

  useEffect(() => {
    if (!sealed) {
      return;
    }
    const timer = window.setTimeout(() => {
      setSealed(false);
      setKept(null);
    }, sealedShowMs);
    return () => window.clearTimeout(timer);
  }, [sealed]);

  const send = async (secret: string) => {
    if (secret.length === 0 || sealed) {
      return;
    }
    setValue("");
    setSealed(true);
    if (!(await onSeal(secret))) {
      setSealed(false);
    }
  };

  const keep = () => {
    if (!sealed) {
      setValue("");
      void onSeal(null);
    }
  };

  const left = shown === null ? 0 : Math.max(0, shown.until - now);
  return {
    shown,
    value,
    sealed,
    coded: shown !== null && shown.kind !== "password" && shown.digits !== null,
    seconds: Math.ceil(left / 1000),
    share: shown !== null && shown.seconds > 0 ? Math.min(1, left / (shown.seconds * 1000)) : 0,
    input,
    typed: (event) => {
      if (shown === null) {
        return;
      }
      const next = cleaned(shown.kind, event.currentTarget.value, shown.digits);
      setValue(next);
      if (shown.digits !== null && next.length === shown.digits) {
        void send(next);
      }
    },
    seal: () => void send(value),
    keep,
    key: (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        keep();
      } else if (event.key === "Enter") {
        event.preventDefault();
        void send(value);
      }
    },
  };
}

function Emblem({ sealed }: { readonly sealed: boolean }) {
  return (
    <div aria-hidden="true" className="relative grid h-[76px] w-[76px] shrink-0 place-items-center">
      <span className="absolute inset-0 animate-dial rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,rgba(77,255,138,0.95)_70deg,transparent_140deg,transparent_200deg,rgba(77,255,138,0.5)_260deg,transparent_320deg)] [mask:radial-gradient(circle,transparent_33px,black_34px)]" />
      <span className="absolute inset-[6px] rounded-full border border-dashed border-green-400/30" />
      <span
        className={`grid h-[52px] w-[52px] place-items-center rounded-full shadow-[0_0_0_1.5px_rgba(77,255,138,0.8),0_0_28px_-2px_rgba(34,229,95,0.8),inset_0_2px_3px_rgba(255,255,255,0.15)] ${sealed ? "bg-[radial-gradient(circle_at_40%_30%,#8dffb0,#1fd65c)] text-[#03100a]" : "bg-[radial-gradient(circle_at_40%_30%,#1b5a30,#03100a)] text-green-300 light:bg-[radial-gradient(circle_at_40%_30%,#ffffff,#d9f8e3)] light:text-[#0b7a31]"}`}
      >
        <Icon name={sealed ? "check" : "lock"} className="h-6 w-6" />
      </span>
    </div>
  );
}

function Cells({ filled, total, compact }: { readonly filled: number; readonly total: number; readonly compact: boolean }) {
  return (
    <div aria-hidden="true" className={`flex justify-between ${compact ? "gap-2" : "gap-2.5"}`}>
      {Array.from({ length: total }, (_, index) => {
        const done = index < filled;
        const here = index === filled;
        return (
          <div
            key={index}
            className={`grid ${compact ? "h-14" : "h-16"} flex-1 place-items-center rounded-2xl transition-shadow duration-200 ease-ui ${well} ${here ? lit : done ? "shadow-[0_0_0_1px_rgba(77,255,138,0.35)]" : "shadow-[0_0_0_1px_rgba(255,255,255,0.08)] light:shadow-[0_0_0_1px_rgba(11,20,15,0.08)]"}`}
          >
            {done && <span className={`${compact ? "h-3 w-3" : "h-3.5 w-3.5"} animate-pop rounded-full bg-green-400 shadow-[0_0_14px_2px_rgba(34,229,95,0.8)]`} />}
            {here && <span className={`${compact ? "h-6" : "h-7"} w-[2px] animate-blink rounded bg-green-300 light:bg-[#13b94a]`} />}
          </div>
        );
      })}
    </div>
  );
}

function Dots({ filled, compact }: { readonly filled: number; readonly compact: boolean }) {
  return (
    <div aria-hidden="true" className={`flex ${compact ? "h-14" : "h-16"} items-center gap-3 rounded-2xl px-5 ${well} ${lit}`}>
      <div className="flex min-w-0 flex-1 items-center gap-[7px] overflow-hidden">
        {Array.from({ length: Math.min(filled, 40) }, (_, index) => (
          <span key={index} className="h-2.5 w-2.5 shrink-0 animate-pop rounded-full bg-green-400 shadow-[0_0_10px_1px_rgba(34,229,95,0.75)]" />
        ))}
        <span className="ml-1 h-7 w-[2px] shrink-0 animate-blink rounded bg-green-300 light:bg-[#13b94a]" />
      </div>
      <span className="shrink-0 font-mono text-[12px] tracking-wider text-ink-faint">{filled === 1 ? "1 character" : `${filled} characters`}</span>
    </div>
  );
}

function Stop({ icon, label, on, crossed = false, compact }: { readonly icon: IconName; readonly label: string; readonly on: boolean; readonly crossed?: boolean; readonly compact: boolean }) {
  if (compact) {
    return (
      <span className={`flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium ${on ? "text-green-300 light:text-[#0b7a31]" : "text-ink-faint"}`}>
        <Icon name={icon} className="h-3.5 w-3.5" />
        <span className={crossed ? "line-through" : ""}>{label}</span>
      </span>
    );
  }
  return (
    <div className={`flex items-center gap-2 ${on ? "text-green-300 light:text-[#0b7a31]" : "text-ink-faint"}`}>
      <span
        className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full ${on ? "bg-green-400/[0.1] shadow-[0_0_0_1px_rgba(77,255,138,0.5)]" : "bg-white/[0.03] shadow-[0_0_0_1px_rgba(255,255,255,0.08)] light:bg-[#0b140f]/[0.03]"}`}
      >
        <Icon name={icon} className="h-4 w-4" />
        {crossed && <span className="absolute h-[1.5px] w-9 -rotate-[35deg] bg-red-400/80" />}
      </span>
      <span className="text-[13px] font-medium whitespace-nowrap">{label}</span>
    </div>
  );
}

export function SealedBody({ sealing, compact }: { readonly sealing: Sealing; readonly compact: boolean }) {
  const { shown, value, sealed, coded, seconds, share, input } = sealing;
  if (shown === null) {
    return null;
  }
  return (
    <>
      {!sealed && (
        <label className="relative block cursor-text" onClick={() => input.current?.focus()}>
          <span className="sr-only">{titles[shown.kind]}</span>
          <input
            ref={input}
            type="password"
            value={value}
            onChange={sealing.typed}
            inputMode={shown.kind === "password" ? "text" : "numeric"}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={shown.digits ?? longest}
            aria-label={titles[shown.kind]}
            className="absolute inset-0 h-full w-full opacity-0"
          />
          {coded ? <Cells filled={value.length} total={shown.digits ?? 0} compact={compact} /> : <Dots filled={value.length} compact={compact} />}
        </label>
      )}
      <div className={`relative flex items-center justify-between rounded-2xl bg-white/[0.025] shadow-[0_0_0_1px_rgba(255,255,255,0.06)] light:bg-[#0b140f]/[0.03] ${compact ? "px-3 py-2.5" : "px-4 py-3"}`}>
        <Stop icon="keyboard" label="You" on compact={compact} />
        <span aria-hidden="true" className={`mx-2 h-[2px] flex-1 ${sealed ? "animate-flow bg-[repeating-linear-gradient(90deg,rgba(77,255,138,0.9)_0_6px,transparent_6px_12px)] bg-[length:48px_2px]" : "bg-green-400/40"}`} />
        <Stop icon="laptop" label="This computer" on compact={compact} />
        <span aria-hidden="true" className="mx-2 h-[2px] flex-1 border-t border-dashed border-white/10 light:border-[#0b140f]/15" />
        <Stop icon="cloud" label={compact ? "Brain" : "Brain never sees it"} on={false} crossed compact={compact} />
      </div>
      {sealed ? (
        <p className="relative text-center text-[13.5px] text-ink-muted">Used once and wiped from memory.</p>
      ) : (
        <>
          <div className={`relative flex items-center ${compact ? "gap-2.5" : "gap-3"}`}>
            {compact ? (
              <button type="button" onClick={sealing.keep} aria-label="Not now" className="glass grid h-14 w-14 shrink-0 place-items-center rounded-full text-ink transition-transform hover:border-red-400/60 hover:text-red-400 active:scale-95">
                <Icon name="cross" className="h-5 w-5" />
              </button>
            ) : (
              <button type="button" onClick={sealing.keep} className="h-14 rounded-full px-6 text-[15px] font-semibold text-ink-muted transition-colors duration-200 ease-ui hover:text-ink">
                Not now
              </button>
            )}
            <button
              type="button"
              onClick={sealing.seal}
              disabled={value.length === 0}
              className="relative flex h-14 flex-1 items-center justify-center gap-2.5 overflow-hidden rounded-full bg-[linear-gradient(180deg,#5dff92,#17c650)] text-[16px] font-bold text-[#03100a] shadow-[0_0_0_1px_rgba(160,255,190,0.8),0_10px_30px_-8px_rgba(34,229,95,0.9),inset_0_1px_0_rgba(255,255,255,0.6)] transition-[filter,transform,opacity] duration-200 ease-ui hover:brightness-110 active:scale-[0.98] disabled:opacity-45"
            >
              <Icon name="lock" className="h-[18px] w-[18px]" />
              Seal and fill in
              <kbd className="ml-1 rounded-md bg-[#03100a]/15 px-2 py-0.5 font-mono text-[11px]">Enter</kbd>
            </button>
          </div>
          <div className="relative flex items-center gap-2.5">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06] light:bg-[#0b140f]/[0.08]">
              <span className="block h-full rounded-full bg-green-400/70 transition-[width] duration-200 ease-linear" style={{ width: `${share * 100}%` }} />
            </div>
            <span className="tabular font-mono text-[12px] text-ink-faint">
              closes itself in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </span>
          </div>
        </>
      )}
    </>
  );
}

export function SealedCard({ ask, onSeal }: SealedCardProps) {
  const sealing = useSealing(ask, onSeal);
  const { shown, sealed } = sealing;
  if (shown === null) {
    return null;
  }
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={sealed ? "Sealed" : shown.asking}
      onKeyDown={sealing.key}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/80 backdrop-blur-[6px] sm:items-center sm:p-6 light:bg-[#0b140f]/25"
    >
      <section className="relative isolate w-full max-w-[560px] animate-rise overflow-hidden rounded-t-[30px] p-px shadow-[0_0_90px_-20px_rgba(31,242,92,0.6)] sm:rounded-[30px] light:shadow-[0_24px_70px_-24px_rgba(20,140,60,0.45)]">
        <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(160deg,rgba(77,255,138,0.7),rgba(77,255,138,0.05)_40%,rgba(77,255,138,0.05)_60%,rgba(77,255,138,0.5))]" />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            sealing.seal();
          }}
          className="relative flex flex-col gap-5 rounded-t-[29px] bg-[#050b07f7] p-7 pb-[max(env(safe-area-inset-bottom),28px)] sm:rounded-[29px] light:bg-[#fbfefc]"
        >
          <span aria-hidden="true" className="pointer-events-none absolute -top-24 left-1/2 h-48 w-80 -translate-x-1/2 rounded-full bg-green-500/[0.13] blur-3xl" />
          <div className="relative flex items-center gap-5">
            <Emblem sealed={sealed} />
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="font-mono text-[11.5px] tracking-[0.3em] text-green-400 light:text-[#0b7a31]">{sealed ? "SEALED" : "FOR YOUR EYES ONLY"}</span>
              <h3 className="text-[21px] leading-snug font-bold break-words text-ink">{sealed ? "Filled in. VENOM carries on." : shown.asking}</h3>
              <span className="flex min-w-0 items-center gap-1.5 text-[13.5px] text-ink-muted">
                <Icon name="app" className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{shown.place === "" ? shown.device : `${shown.place} on ${shown.device}`}</span>
              </span>
            </div>
          </div>
          <SealedBody sealing={sealing} compact={false} />
        </form>
      </section>
    </div>
  );
}
