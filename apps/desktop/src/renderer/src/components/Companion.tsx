import { pauseLimits, type Message, type PauseStage, type SafetySettings, type StuckBrain, type Task } from "@venom/contracts";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useStore } from "zustand";
import type { VenomBridge } from "../../../shared/bridge.ts";
import { briefWords, jobTitle } from "../chat-folds.ts";
import { companionView, lastTalk, saidDuring, talkDuring, type Talk } from "../companion-state.ts";
import { createConversation, type Scheduler } from "../conversation-store.ts";
import { movesOf } from "../tasks-state.ts";
import { headLook, headView, type HeadChoice } from "../head-view.ts";
import { keptHead, painted } from "../head/kept-head.ts";
import { useEar } from "../use-ear.ts";
import { useJobHands } from "../use-job-hands.ts";
import { useVoice } from "../use-voice.ts";
import { useBlocker } from "../use-blocker.ts";
import { useSealed } from "../use-sealed.ts";
import { useTasks } from "../use-tasks.ts";
import { useVision } from "../use-vision.ts";
import { Emblem } from "./Emblem.tsx";
import { Head as Face } from "./Head.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { blockerWords } from "./blocker-words.ts";
import { handsRing, JobAsks, JobNow, JobShell, JobSteps, JobTop } from "./JobWindow.tsx";
import { HeldJob, Lens } from "./Lens.tsx";
import { Pipe } from "./Pipe.tsx";
import { SealedBody, useSealing } from "./SealedCard.tsx";
import { EngineSwitch, stuckChoices, stuckLook } from "./StuckBrain.tsx";

type Tone = "green" | "amber";

const longQuestion = 70;

const scheduler: Scheduler = {
  frame: (run) => {
    requestAnimationFrame(() => run());
  },
  later: (run, ms) => {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  },
};

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

function useDeviceId(bridge: VenomBridge): string | null {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const follow = (view: Awaited<ReturnType<VenomBridge["auth"]>>) => active && setDeviceId(view.kind === "signed_in" ? view.device.id : null);
    void bridge.auth().then(follow);
    const stop = bridge.onAuth(follow);
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);
  return deviceId;
}

function Shell({ tone, children }: { readonly tone: Tone; readonly children: ReactNode }) {
  const sweep = tone === "amber" ? "#ffc93c" : "#2df06a";
  const soft = tone === "amber" ? "#ffe39a" : "#9dffbd";
  return (
    <section className={`relative isolate w-[420px] overflow-hidden rounded-[30px] p-[1.6px] ${tone === "amber" ? "shadow-[0_24px_50px_-20px_rgba(0,0,0,0.9),0_0_50px_-16px_rgba(255,201,60,0.85)]" : "shadow-[0_24px_50px_-20px_rgba(0,0,0,0.9),0_0_50px_-18px_rgba(34,229,95,0.9)]"} light:shadow-[0_24px_44px_-22px_rgba(20,60,35,0.5)]`}>
      <span className="absolute inset-0 bg-white/[0.1] light:bg-[#e2ebe5]" />
      <span
        className="absolute top-1/2 left-1/2 aspect-square w-[170%] -translate-x-1/2 -translate-y-1/2 animate-sweep"
        style={{ background: `conic-gradient(from 0deg, transparent 0deg, ${sweep} 50deg, ${soft} 95deg, transparent 150deg, transparent 220deg, ${sweep} 300deg, transparent 340deg)` }}
      />
      <div className="relative flex flex-col gap-4 rounded-[28.5px] bg-linear-to-b from-[rgba(16,28,20,0.98)] to-[rgba(3,7,5,0.99)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] light:from-[#ffffff] light:to-[#f6faf7] light:shadow-[inset_0_1px_0_#fff]">
        <span className="pointer-events-none absolute -top-20 -right-12 h-48 w-48 rounded-full bg-green-500/[0.14] blur-3xl light:bg-green-500/[0.08]" />
        {children}
      </div>
    </section>
  );
}

function Round({ icon, label, onClick, danger = false }: { readonly icon: IconName; readonly label: string; readonly onClick: () => void; readonly danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`glass grid h-10 w-10 shrink-0 place-items-center rounded-full transition-[transform,color,border-color] active:scale-95 ${danger ? "text-red-400 hover:border-red-400/60" : "text-ink hover:border-green-400/50 hover:text-green-300"}`}
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

function StopOrb({ onClick }: { readonly onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Stop" title="Stop" className="group relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition-transform duration-200 ease-ui active:scale-90">
      <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_40%,#2a0d10,#0a0405_70%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_18px_-4px_rgba(255,64,64,0.7)] transition-shadow duration-200 group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_26px_-2px_rgba(255,64,64,0.95)] light:bg-[radial-gradient(circle_at_50%_40%,#ffffff,#fdecec_75%)] light:shadow-[inset_0_1px_0_#fff,0_0_0_1px_rgba(240,58,58,0.25),0_6px_14px_-8px_rgba(240,58,58,0.6)]" />
      <span className="absolute inset-0 animate-dial rounded-full [mask:radial-gradient(circle,transparent_17px,black_18px)]" style={{ background: "conic-gradient(from 0deg, transparent 0deg, #ff4d4d 70deg, #ffb3b3 110deg, transparent 160deg, transparent 220deg, #ff4d4d 300deg, transparent 350deg)" }} />
      <span className="absolute inset-[5px] rounded-full border border-red-400/25" />
      <span className="relative h-[11px] w-[11px] rounded-[3px] bg-[linear-gradient(160deg,#ff8a8a,#f03a3a_55%,#b31818)] shadow-[0_0_10px_2px_rgba(255,60,60,0.85),inset_0_1px_0_rgba(255,255,255,0.55)] transition-transform duration-200 group-hover:scale-110" />
    </button>
  );
}

function Close({ onClick }: { readonly onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Close"
      title="Close (I stay near the clock)"
      className="group glossy-red grid h-10 w-10 shrink-0 place-items-center rounded-full transition-[transform,filter,box-shadow] duration-200 hover:brightness-110 hover:shadow-[inset_0_2px_2px_rgba(255,255,255,0.5),0_0_28px_-2px_rgba(240,58,58,1)] active:scale-90"
    >
      <Icon name="cross" className="h-4 w-4 transition-transform duration-200 group-hover:rotate-90" />
    </button>
  );
}

interface HeadProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly tone: Tone;
  readonly whole?: boolean;
  readonly onStop: (() => void) | null;
  readonly onOpen: () => void;
  readonly onHide: () => void;
}

function Head({ eyebrow, title, tone, whole = false, onStop, onOpen, onHide }: HeadProps) {
  return (
    <div className="relative flex items-center gap-3">
      <button type="button" onClick={onOpen} className="shrink-0 rounded-full" aria-label="Open VENOM">
        <Emblem size={48} alive />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`hud flex items-center gap-2 text-[10.5px] font-bold ${tone === "amber" ? "text-status-wait" : "text-green-300"}`}>
          <span className="relative flex h-2 w-2">
            <span className={`absolute inset-0 animate-ping rounded-full ${tone === "amber" ? "bg-status-wait/70" : "bg-green-400/70"}`} />
            <span className={`relative h-2 w-2 rounded-full ${tone === "amber" ? "bg-status-wait" : "bg-green-400"}`} />
          </span>
          {eyebrow}
        </span>
        <h1 className={`${whole ? "max-h-[210px] overflow-y-auto" : "line-clamp-3"} ${whole && title.length > longQuestion ? "text-[15.5px]" : "text-[18.5px]"} leading-snug font-bold text-ink`}>{title}</h1>
      </div>
      {onStop !== null && <StopOrb onClick={onStop} />}
      <Close onClick={onHide} />
    </div>
  );
}

function TellBar({ placeholder, onSay, busy, big }: { readonly placeholder: string; readonly onSay: (text: string) => void; readonly busy: boolean; readonly big: boolean }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const said = text.trim();
    if (said.length > 0 && !busy) {
      onSay(said);
      setText("");
    }
  };
  return (
    <form
      onSubmit={submit}
      className={`relative flex items-center gap-2 rounded-full bg-linear-to-b from-[rgba(14,26,18,0.95)] to-[rgba(2,6,4,0.98)] py-1.5 pr-1.5 pl-[18px] shadow-[0_0_0_1.6px_#2df06a,0_0_22px_-6px_rgba(34,229,95,0.8),inset_0_0_16px_-8px_rgba(34,229,95,0.6)] light:from-[#ffffff] light:to-[#ffffff] light:shadow-[0_0_0_1.5px_#c9e9d4,0_10px_20px_-14px_rgba(20,60,35,0.45)] ${big ? "min-h-[62px]" : "min-h-[54px]"}`}
    >
      <input
        ref={field}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        maxLength={2000}
        className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-muted"
      />
      <button type="submit" disabled={busy || text.trim().length === 0} aria-label="Send" className={`glossy grid shrink-0 place-items-center rounded-full transition-[opacity,transform] active:scale-95 disabled:opacity-45 ${big ? "h-[50px] w-[50px]" : "h-11 w-11"}`}>
        <Icon name="send" className="h-5 w-5" />
      </button>
    </form>
  );
}

function Said({ lines }: { readonly lines: readonly Message[] }) {
  if (lines.length === 0) {
    return null;
  }
  return (
    <div className="relative flex flex-col gap-1.5">
      {lines.map((message) => (
        <div key={message.id} className={`flex ${message.speaker === "user" ? "justify-end" : "justify-start"}`}>
          <span className={`line-clamp-3 max-w-[85%] rounded-2xl px-3 py-1.5 text-[14px] text-ink ${message.speaker === "user" ? "glass" : "glass-glow"}`}>{message.text}</span>
        </div>
      ))}
    </div>
  );
}

function Choices({ choices, picked, onPick }: { readonly choices: readonly string[]; readonly picked: string | null; readonly onPick: (choice: string) => void }) {
  if (choices.length === 0) {
    return null;
  }
  return (
    <div className="relative flex flex-col gap-2">
      <span className="hud text-[10.5px] text-ink-muted">I can see</span>
      <div className="grid grid-cols-2 gap-2">
        {choices.map((choice) => (
          <button
            key={choice}
            type="button"
            disabled={picked !== null}
            onClick={() => onPick(choice)}
            className={`truncate rounded-2xl px-3.5 py-3 text-left text-[15px] font-medium text-ink transition-[border-color,box-shadow,opacity] active:scale-[0.98] ${picked === choice ? "glass-glow" : picked !== null ? "glass opacity-45" : "glass hover:border-green-400/50"}`}
          >
            {choice}
          </button>
        ))}
      </div>
    </div>
  );
}

const pauseLook: Readonly<Record<PauseStage, { readonly eyebrow: string; readonly tone: Tone; readonly note: string | null }>> = {
  yours: { eyebrow: "VENOM · Your turn", tone: "amber", note: `I'll ask before I carry on, once you've left the mouse and keyboard for ${pauseLimits.quietSeconds} seconds.` },
  soon: { eyebrow: "VENOM · Ready", tone: "green", note: null },
  held: { eyebrow: "VENOM · Waiting", tone: "amber", note: "No timer now. I won't touch anything until you tell me." },
};

const choiceIcon = (choice: string, index: number): IconName => (index > 0 ? "play" : choice.toLowerCase() === "wait" ? "pause" : "stop");

function Countdown() {
  const [left, setLeft] = useState<number>(pauseLimits.countdownSeconds * 1000);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setLeft(Math.max(0, pauseLimits.countdownSeconds * 1000 - (Date.now() - started))), 100);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="relative flex flex-col gap-2">
      <div className="flex items-center justify-between text-[14px] text-ink-muted">
        <span>Carrying on by myself in</span>
        <span className="font-mono text-[17px] font-bold text-green-300">{Math.ceil(left / 1000)} s</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/[0.07] shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)] light:shadow-[inset_0_2px_3px_rgba(20,60,35,0.15)]">
        <div className="h-full rounded-full bg-linear-to-r from-[#0fa743] to-[#5dff95] shadow-[0_0_12px_rgba(77,255,124,0.9)] transition-[width] duration-100 ease-linear" style={{ width: `${(left / (pauseLimits.countdownSeconds * 1000)) * 100}%` }} />
      </div>
    </div>
  );
}

function Pause({ stage, choices, picked, onPick }: { readonly stage: PauseStage; readonly choices: readonly string[]; readonly picked: string | null; readonly onPick: (choice: string) => void }) {
  const { note } = pauseLook[stage];
  const big = stage === "soon";
  return (
    <>
      {note !== null && (
        <div className="glass relative flex items-center gap-3 rounded-2xl px-3.5 py-3">
          <Icon name={stage === "held" ? "hourglass" : "mouse"} className="h-4 w-4 shrink-0 text-status-wait" />
          <span className="text-[14px] leading-snug text-ink">{note}</span>
        </div>
      )}
      {big && picked === null && <Countdown />}
      <div className="relative flex gap-2.5">
        {choices.map((choice, index) => (
          <button
            key={choice}
            type="button"
            disabled={picked !== null}
            onClick={() => onPick(choice)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-full font-semibold transition-transform active:scale-[0.97] disabled:opacity-50 ${big ? "h-14 text-[16px]" : "h-12 text-[15px]"} ${index > 0 ? "glossy font-bold" : "glass text-ink"}`}
          >
            <Icon name={choiceIcon(choice, index)} className={big ? "h-4 w-4" : "h-3.5 w-3.5"} />
            {choice}
          </button>
        ))}
      </div>
    </>
  );
}

interface StuckProps {
  readonly stuck: StuckBrain;
  readonly choices: readonly string[];
  readonly picked: string | null;
  readonly onPick: (choice: string) => void;
  readonly onStop: (() => void) | null;
}

function Asked({ words }: { readonly words: string }) {
  return (
    <div className="glass relative flex items-start gap-2.5 rounded-2xl px-3.5 py-3">
      <Icon name="chat" className="mt-0.5 h-4 w-4 shrink-0 text-status-wait" />
      <span className="line-clamp-2 text-[14.5px] font-medium leading-snug text-ink">{words}</span>
    </div>
  );
}

function Stuck({ stuck, choices, picked, onPick, onStop }: StuckProps) {
  const { switching, keep } = stuckChoices(stuck, choices);
  const look = stuckLook(stuck);
  const busy = picked !== null;
  const before = stuck.reason === "big_job";
  return (
    <div className="relative flex flex-col gap-2.5">
      <EngineSwitch stuck={stuck} />
      {look.why !== null && <p className="px-1 text-[14px] leading-snug text-ink-muted">{look.why}</p>}
      {switching !== null && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onPick(switching)}
          className="glossy-amber flex h-14 items-center justify-center gap-2 rounded-full px-4 text-[16px] font-bold transition-transform active:scale-[0.97] disabled:opacity-50"
        >
          <Icon name="bolt" className="h-4.5 w-4.5" />
          {switching}
        </button>
      )}
      <div className={`grid gap-2 ${before ? "grid-cols-1" : "grid-cols-2"}`}>
        <button
          type="button"
          disabled={busy}
          onClick={() => onPick(keep)}
          className={`flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition-transform active:scale-[0.97] disabled:opacity-50 ${switching === null ? "glossy-amber font-bold" : "glass text-ink hover:border-status-wait/60"}`}
        >
          <Icon name={look.keepIcon} className={look.keepIcon === "play" ? "h-3.5 w-3.5" : "h-4 w-4"} />
          {keep}
        </button>
        {!before && (
          <button
            type="button"
            disabled={onStop === null}
            onClick={() => onStop?.()}
            className="glass flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-red-400 transition-transform hover:border-red-400/60 active:scale-[0.97]"
          >
            <Icon name="stop" className="h-3.5 w-3.5" />
            Stop
          </button>
        )}
      </div>
    </div>
  );
}

function Orb({ ok }: { readonly ok: boolean }) {
  const id = useId().replace(/:/gu, "");
  const glow = ok ? "#3dff7a" : "#ffc93c";
  return (
    <span className="relative grid h-[84px] w-[84px] shrink-0 place-items-center">
      <span className={`absolute inset-1 rounded-full blur-2xl ${ok ? "bg-green-400/55" : "bg-status-wait/50"}`} />
      <span className={`absolute inset-[7px] rounded-full border ${ok ? "border-green-300/40 bg-green-400/[0.08]" : "border-status-wait/40 bg-status-wait/[0.08]"}`} />
      <span className={`relative grid h-[54px] w-[54px] place-items-center rounded-full ${ok ? "glossy shadow-[0_0_0_3px_rgba(255,255,255,0.12),0_0_30px_-4px_rgba(61,255,122,0.95)]" : "glossy-amber shadow-[0_0_0_3px_rgba(255,255,255,0.12),0_0_30px_-4px_rgba(255,201,60,0.95)]"}`}>
        <span className={`grid h-[40px] w-[40px] place-items-center rounded-full ${ok ? "bg-[radial-gradient(circle_at_40%_30%,#1f7a3d,#063517_70%)]" : "bg-[radial-gradient(circle_at_40%_30%,#8a5c00,#3d2600_70%)]"} shadow-[inset_0_2px_4px_rgba(0,0,0,0.55)]`}>
          <Icon name={ok ? "check" : "warning"} className={`h-6 w-6 ${ok ? "text-[#d9ffe4]" : "text-[#fff1c4]"} drop-shadow-[0_0_6px_rgba(255,255,255,0.7)]`} />
        </span>
      </span>
      <svg viewBox="0 0 84 84" className="pointer-events-none absolute -inset-3 h-[108px] w-[108px] overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={glow} stopOpacity="0" />
            <stop offset="0.35" stopColor={glow} />
            <stop offset="0.7" stopColor="#ffffff" />
            <stop offset="1" stopColor={glow} stopOpacity="0" />
          </linearGradient>
        </defs>
        <ellipse cx="42" cy="42" rx="46" ry="13" transform="rotate(-24 42 42)" fill="none" stroke={`url(#${id})`} strokeWidth="1.6" className="drop-shadow-[0_0_4px_rgba(61,255,122,0.9)]" />
      </svg>
    </span>
  );
}

function Headline({ words, ok }: { readonly words: string; readonly ok: boolean }) {
  const cut = words.lastIndexOf(" ");
  const head = cut > 0 ? words.slice(0, cut) : "";
  const tail = cut > 0 ? words.slice(cut + 1) : words;
  return (
    <span className="line-clamp-3 text-[20px] leading-[1.15] font-extrabold tracking-[-0.015em] text-ink">
      {head}
      {head.length > 0 && " "}
      <span className={`relative inline-block ${ok ? "text-green-500 light:text-green-600" : "text-status-wait"}`}>
        {tail}
        <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="absolute -bottom-1.5 left-0 h-2 w-[110%]" aria-hidden="true">
          <path d="M1 6 C 30 1, 70 1, 99 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="drop-shadow-[0_0_3px_currentColor]" />
        </svg>
      </span>
    </span>
  );
}

function Figure({ icon, value, label, share }: { readonly icon: IconName; readonly value: string; readonly label: string; readonly share: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 px-2 py-2.5">
      <div className="flex items-center gap-2">
        <span className="glossy grid h-8 w-8 shrink-0 place-items-center rounded-full">
          <Icon name={icon} className="h-4 w-4" />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="text-[17px] leading-none font-extrabold text-ink tabular-nums">{value}</span>
          <span className="mt-1 text-[8.5px] font-semibold tracking-[0.24em] text-ink-muted uppercase">{label}</span>
        </div>
      </div>
      <span className="mx-1 h-[3px] overflow-hidden rounded-full bg-white/[0.07] light:bg-[#e6f0ea]">
        <span className="block h-full rounded-full bg-linear-to-r from-[#0fa743] to-[#5dff95] shadow-[0_0_8px_rgba(77,255,124,0.9)]" style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
    </div>
  );
}

function clock(task: Task): string {
  const seconds = Math.max(1, Math.round((Date.parse(task.updated_at) - Date.parse(task.created_at)) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Backdrop({ ok }: { readonly ok: boolean }) {
  return (
    <>
      <svg viewBox="0 0 380 260" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 -z-10 h-full w-full" aria-hidden="true">
        <path d="M250 0 C 300 70, 230 140, 300 210 S 360 260, 380 250 L380 0 Z" className={ok ? "fill-green-400/[0.07] light:fill-green-300/25" : "fill-status-wait/[0.06]"} />
        <path d="M300 0 C 340 60, 290 120, 340 180 S 380 230, 380 220 L380 0 Z" className={ok ? "fill-green-400/[0.09] light:fill-green-400/25" : "fill-status-wait/[0.08]"} />
        <path d="M0 260 C 90 220, 200 250, 380 205 L380 260 Z" className={ok ? "fill-green-400/[0.06] light:fill-green-300/20" : "fill-status-wait/[0.05]"} />
      </svg>
      <span className="pointer-events-none absolute top-3 left-3 -z-10 h-14 w-20 opacity-60 [background-image:radial-gradient(rgba(77,255,124,0.55)_1px,transparent_1.3px)] [background-size:9px_9px] [mask-image:linear-gradient(135deg,black,transparent_80%)] light:[background-image:radial-gradient(rgba(20,170,70,0.45)_1px,transparent_1.3px)]" />
      <span className={`pointer-events-none absolute inset-x-8 top-0 h-px bg-linear-to-r from-transparent ${ok ? "via-green-300/90" : "via-status-wait/90"} to-transparent`} />
    </>
  );
}

function Finished({ task, onOpen }: { readonly task: Task; readonly onOpen: () => void }) {
  const ok = task.status === "completed";
  const brief = briefWords(task) ?? (ok ? "All done" : "I could not finish this one");
  const total = task.checklist.length;
  const steps = task.checklist.filter((step) => step.state === "done").length;
  const stepShare = total === 0 ? (ok ? 1 : 0) : steps / total;
  return (
    <div className={`relative isolate flex flex-col gap-3 overflow-hidden rounded-[24px] border p-3.5 ${ok ? "border-green-400/35 light:border-[#c6ecd3]" : "border-status-wait/45"} bg-linear-to-br from-[rgba(20,44,28,0.96)] via-[rgba(7,17,11,0.97)] to-[rgba(3,9,5,0.99)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_36px_-24px_rgba(0,0,0,0.9)] light:from-[#ffffff] light:via-[#f7fcf9] light:to-[#ecf9f0] light:shadow-[inset_0_1px_0_#fff,0_18px_34px_-24px_rgba(20,90,45,0.55)]`}>
      <Backdrop ok={ok} />
      <div className="flex items-center gap-2">
        <Orb ok={ok} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <span className={`flex h-7 items-center gap-2 rounded-full border px-2.5 text-[10.5px] font-extrabold tracking-[0.08em] uppercase shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_6px_14px_-8px_rgba(0,0,0,0.6)] ${ok ? "border-green-400/35 bg-green-400/[0.08] text-green-300 light:border-[#cdeed8] light:bg-[#ffffff] light:text-green-600" : "border-status-wait/40 bg-status-wait/[0.08] text-status-wait light:bg-[#ffffff]"}`}>
            <span className={`h-2 w-2 rounded-full ${ok ? "bg-green-400 shadow-[0_0_8px_#3dff7a]" : "bg-status-wait shadow-[0_0_8px_#ffc93c]"}`} />
            {ok ? "Done" : "Did not finish"}
            {task.by_heart > 0 && (
              <>
                <span className="h-3 w-px bg-current opacity-40" />
                <Icon name="bolt" className="h-3 w-3" />
                By heart
              </>
            )}
            <span className="h-3 w-px bg-current opacity-40" />
            <Icon name="hourglass" className="h-3 w-3" />
            <span className="tabular-nums">{timeFormat.format(new Date(task.updated_at))}</span>
          </span>
          <Headline words={brief} ok={ok} />
        </div>
      </div>
      <button
        type="button"
        onClick={onOpen}
        title="See it in VENOM"
        className="group flex items-center gap-2.5 self-start rounded-full py-0.5 pr-1 pl-0.5 text-left transition-colors"
      >
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border ${ok ? "border-green-400/35 bg-green-400/[0.1] text-green-300 light:border-[#cdeed8] light:bg-[#eafaf0] light:text-green-600" : "border-status-wait/40 bg-status-wait/[0.1] text-status-wait"}`}>
          <Icon name="eye" className="h-4 w-4" />
        </span>
        <span className="max-w-[230px] truncate text-[14px] font-semibold text-ink-muted transition-colors group-hover:text-ink">
          {task.title ?? "See the whole job"}
          {task.by_heart > 0 && task.moves > 0 && <span className="text-green-300 light:text-green-600">{` · ${Math.min(task.by_heart, task.moves)} of ${task.moves} by heart`}</span>}
        </span>
        <span className={`grid h-6 w-6 place-items-center rounded-full border transition-transform group-hover:translate-x-0.5 ${ok ? "border-green-400/50 text-green-300 light:text-green-600" : "border-status-wait/50 text-status-wait"}`}>
          <Icon name="send" className="h-3 w-3" />
        </span>
      </button>
      <div className="grid grid-cols-3 divide-x divide-white/[0.08] rounded-[18px] border border-white/[0.09] bg-black/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_24px_-16px_rgba(0,0,0,0.9)] backdrop-blur-sm light:divide-[#e3efe7] light:border-[#e3efe7] light:bg-[#ffffff]/85 light:shadow-[0_12px_24px_-18px_rgba(20,90,45,0.45)]">
        <Figure icon="hourglass" value={clock(task)} label="Time" share={1} />
        <Figure icon="tap" value={String(task.moves)} label={task.moves === 1 ? "Move" : "Moves"} share={Math.min(1, task.moves / 12)} />
        <Figure icon="list" value={total === 0 ? "-" : `${steps}/${total}`} label="Steps" share={stepShare} />
      </div>
    </div>
  );
}

function plain(text: string): string {
  return text.replace(/\*\*|__|`/gu, "").replace(/^#{1,6}\s+/gmu, "");
}

function Conversation({ talk, onOpen }: { readonly talk: Talk; readonly onOpen: () => void }) {
  const reply = talk.reply;
  const words = reply !== null ? plain(reply.text) : talk.writing !== null ? plain(talk.writing) : null;
  return (
    <div className="relative flex flex-col gap-2.5">
      <div className="flex justify-end">
        <span className="glass line-clamp-3 max-w-[85%] rounded-2xl px-3 py-1.5 text-[14px] text-ink">{talk.asked.text}</span>
      </div>
      <div className="glass-glow relative flex items-start gap-2.5 rounded-[18px] p-3.5">
        {words === null && talk.failure === null && (
          <span className="flex items-center gap-1.5 py-1 text-[14px] text-green-300">
            <span className="h-1.5 w-1.5 animate-ping rounded-full bg-green-400" />
            Thinking...
          </span>
        )}
        {talk.failure !== null && words === null && <span className="text-[14px] text-status-wait">I couldn't answer just now, buddy. Your message is safe; open VENOM to try again.</span>}
        {words !== null && (
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {reply?.document != null && (
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-green-300">
                <Icon name="file" className="h-3.5 w-3.5" />
                {reply.document.title}
              </span>
            )}
            <p className="max-h-[220px] overflow-y-auto pr-1 text-[15px] leading-snug whitespace-pre-line text-ink">{words}</p>
          </div>
        )}
        <Round icon="eye" label="See it in VENOM" onClick={onOpen} />
      </div>
    </div>
  );
}

function Decide({ busy, onAnswer }: { readonly busy: boolean; readonly onAnswer: (answer: "approve" | "decline") => void }) {
  return (
    <div className="relative flex items-center gap-2.5">
      <button
        type="button"
        aria-label="No"
        disabled={busy}
        onClick={() => onAnswer("decline")}
        className="glass grid h-14 w-14 shrink-0 place-items-center rounded-full text-ink transition-transform hover:border-red-400/60 hover:text-red-400 active:scale-95"
      >
        <Icon name="cross" className="h-5 w-5" />
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onAnswer("approve")}
        className="glossy flex h-14 flex-1 items-center justify-center gap-2 rounded-full text-[16.5px] font-bold transition-transform active:scale-[0.97] disabled:opacity-50"
      >
        <Icon name="check" className="h-5 w-5" />
        Yes, do it
      </button>
    </div>
  );
}

export function Companion({ bridge }: { readonly bridge: VenomBridge }) {
  const [conversation] = useState(() => createConversation(bridge, scheduler));
  const connection = useStore(conversation.store, (state) => state.connection);
  const messages = useStore(conversation.store, (state) => state.messages);
  const send = useStore(conversation.store, (state) => state.send);
  const answers = useStore(conversation.store, (state) => state.answers);
  const deviceId = useDeviceId(bridge);
  const tasks = useTasks(bridge, connection);
  const [picked, setPicked] = useState<string | null>(null);
  const [saying, setSaying] = useState(false);
  const [settings, setSettings] = useState<SafetySettings | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const secret = useSealed(bridge);
  const sealing = useSealing(secret.ask, secret.seal);
  const { held } = useBlocker(bridge);
  const live = deviceId === null ? ({ kind: "hidden" } as const) : companionView(tasks.state.tasks.values(), (taskId) => movesOf(tasks.state, taskId), deviceId, (list) => lastTalk(messages, answers, list), (open) => talkDuring(messages, answers, open));
  const task: Task | null = live.kind === "hidden" || live.kind === "ready" ? null : live.task;
  const vision = useVision(bridge, task?.id ?? null);
  const { job, busy, mine } = useJobHands(bridge, task?.id ?? null);
  const [called, setCalled] = useState(false);
  const seen = headView(live, true);
  const free = held === null && sealing.shown === null;
  const { call, end, wait, allow } = useVoice(bridge, seen?.line ?? null, live.kind !== "hidden" && live.kind !== "ready", free && seen !== null);
  useEar(bridge);
  const inCall = call.phase !== "away" || call.note !== null;
  const head = free ? headView(live, inCall) : null;
  const quiet = live.kind === "ready" && live.talk === null && (busy || mine(live.last));
  const view = held === null && head === null && !called && !quiet ? live : ({ kind: "hidden" } as const);
  const question = view.kind === "ask" || view.kind === "stuck" || view.kind === "pause" ? view.question.question : null;
  const said = task === null ? [] : saidDuring(messages, task);
  const { loadMoves } = tasks;

  useEffect(() => conversation.connect(), [conversation]);

  useEffect(() => bridge.onCompanionShown((ticket) => void painted().then(() => bridge.companionDrawn(ticket))), [bridge]);

  useEffect(() => {
    const ready = window.setTimeout(keptHead, 1500);
    return () => window.clearTimeout(ready);
  }, []);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.overflow = "hidden";
  }, []);

  useEffect(() => {
    if (task !== null) {
      loadMoves(task.id);
    }
  }, [task?.id, task?.status, loadMoves]);

  useEffect(() => {
    setPicked(null);
  }, [question]);

  useEffect(() => {
    let active = true;
    if (connection === "online") {
      void bridge.safety().then((result) => active && result.ok && setSettings(result.settings));
    }
    return () => {
      active = false;
    };
  }, [bridge, connection]);

  const sealingShown = sealing.shown !== null;
  const asking = sealingShown || (head !== null && head.choices.length > 0) || view.kind === "ask" || view.kind === "stuck" || view.kind === "pause" || view.kind === "confirm";
  const empty = view.kind === "hidden" && !sealingShown && held === null && head === null;
  useLayoutEffect(() => {
    const element = root.current;
    if (element === null) {
      return;
    }
    const fit = () => void bridge.companionFit(empty ? 0 : Math.ceil(element.offsetWidth), empty ? 0 : Math.ceil(element.offsetHeight), asking, head === null ? "corner" : "crown");
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bridge, view.kind, asking, question, empty, sealing.sealed, held?.kind, head === null]);

  const say = async (text: string) => {
    setSaying(true);
    await send(text);
    setSaying(false);
  };
  const pick = (choice: string) => {
    setPicked(choice);
    void say(choice);
  };
  const open = () => void bridge.companionOpen();
  const hide = () => void bridge.companionHide();
  const stop = task === null ? null : () => void tasks.stopTask(task.id);
  const alwaysFine = async () => {
    if (settings === null || view.kind !== "confirm") {
      return;
    }
    const skip = settings.skip_asking.includes("reaches_outside") ? settings.skip_asking : [...settings.skip_asking, "reaches_outside" as const];
    const result = await bridge.setSafety({ ...settings, skip_asking: skip });
    if (result.ok) {
      setSettings(result.settings);
    }
    await tasks.answerMove(view.task.id, view.move.id, "approve");
  };
  const [told, setTold] = useState<string | null>(null);
  useEffect(() => {
    if (inCall) {
      setCalled(true);
    } else if (called) {
      if (live.kind === "ready") {
        void bridge.companionHide();
      }
      setCalled(false);
    }
  }, [bridge, inCall, called, live.kind]);
  useEffect(() => {
    if (call.phase === "speaking" || call.phase === "listening") {
      setTold(seen?.line?.key ?? null);
    }
  }, [call.phase, seen?.line?.key]);
  const through = useCallback((on: boolean) => void bridge.companionThrough(on), [bridge]);
  const choose = (choice: HeadChoice) => {
    if (choice.kind === "allow") {
      allow();
      return;
    }
    if (choice.kind === "refuse") {
      end();
      return;
    }
    wait();
    if (choice.kind === "say") {
      void say(choice.words);
    } else if (live.kind === "confirm") {
      void tasks.answerMove(live.task.id, live.move.id, choice.kind);
    }
  };
  const title = task === null ? "" : jobTitle(task, task.request_text);

  return (
    <div ref={root} className={`inline-flex select-none ${head === null ? "p-3" : "px-3 pb-3"}`}>
      {head !== null && (
        <Face
          look={headLook(head, call, head.line?.key === told)}
          stop={stop === null ? null : <StopOrb onClick={stop} />}
          onChoose={choose}
          onHide={() => {
            end();
            hide();
          }}
          onThrough={through}
        />
      )}
      {sealing.shown !== null && (
        <div role="alertdialog" aria-label={sealing.sealed ? "Sealed" : sealing.shown.asking} onKeyDown={sealing.key}>
          {job !== null ? (
            <JobShell job={job} waits={!sealing.sealed}>
              <JobTop job={job} ring={null} onStop={() => void bridge.stopBuild(job.build.job)} onOpen={open} />
              <JobAsks words={sealing.sealed ? "Filled in. I carry on." : sealing.shown.asking} />
              <SealedBody sealing={sealing} compact />
            </JobShell>
          ) : (
            <Shell tone="green">
              <Head eyebrow={sealing.sealed ? "VENOM · Sealed" : "VENOM · Just for you"} title={sealing.sealed ? "Filled in. I carry on." : sealing.shown.asking} tone="green" onStop={stop} onOpen={open} onHide={hide} />
              <SealedBody sealing={sealing} compact />
            </Shell>
          )}
        </div>
      )}
      {sealing.shown === null && held !== null && (
        <Shell tone="green">
          <Head eyebrow="VENOM · On hold" title={blockerWords[held.kind].title(held.balance)} tone="green" onStop={stop} onOpen={open} onHide={hide} />
          <div className="glass relative flex items-center gap-3 rounded-2xl px-3.5 py-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-green-400/[0.12] text-green-300 shadow-[0_0_0_1px_rgba(77,255,138,0.5)] light:text-[#0b7a31]">
              <Icon name={blockerWords[held.kind].icon} className="h-4 w-4" />
            </span>
            <span className="flex-1 text-[14.5px] leading-snug text-ink">{blockerWords[held.kind].handed[1]}</span>
          </div>
          {task !== null && <Pipe steps={task.checklist} />}
          <button type="button" onClick={() => void bridge.blockerAct("show")} className="glass flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-ink transition-transform active:scale-[0.98]">
            <Icon name="sparkle" className="h-4 w-4 text-green-300 light:text-[#0b7a31]" />
            Show me what's wrong
          </button>
        </Shell>
      )}
      {sealing.shown === null && view.kind === "ready" && (
        <Shell tone="green">
          <Head eyebrow="VENOM · Ready" title="What's next, buddy?" tone="green" onStop={null} onOpen={open} onHide={hide} />
          {view.talk !== null ? <Conversation talk={view.talk} onOpen={open} /> : view.last !== null && <Finished task={view.last} onOpen={open} />}
          <TellBar key="ready" placeholder="Ask anything, or tell me what to do" busy={saying} big onSay={(text) => void say(text)} />
        </Shell>
      )}
      {sealing.shown === null && job !== null && task !== null && view.kind !== "hidden" && view.kind !== "ready" && (
        <JobShell job={job} waits={view.kind !== "working"}>
          <JobTop job={job} ring={view.kind === "working" ? handsRing(view.move, vision) : null} onStop={() => void bridge.stopBuild(job.build.job)} onOpen={open} />
          {view.kind === "working" ? <JobNow task={task} move={view.move} vision={vision} /> : <JobAsks words={view.kind === "waiting" ? "Waiting for you, buddy" : view.kind === "confirm" ? [view.title, view.move.detail ?? ""].join(" ").trim() : view.question.question} />}
          <JobSteps task={task} />
          {view.kind === "working" && <Said lines={said} />}
          {view.kind === "ask" && <Choices choices={view.question.choices} picked={picked} onPick={pick} />}
          {view.kind === "pause" && <Pause stage={view.stage} choices={view.question.choices} picked={picked} onPick={pick} />}
          {view.kind === "stuck" && <Stuck stuck={view.stuck} choices={view.question.choices} picked={picked} onStop={() => void bridge.stopBuild(job.build.job)} onPick={pick} />}
          {view.kind === "confirm" && <Decide busy={tasks.sending.has(view.move.id)} onAnswer={(answer) => void tasks.answerMove(task.id, view.move.id, answer)} />}
          {(view.kind === "working" || view.kind === "ask" || view.kind === "waiting") && <TellBar key={`job-${view.kind}`} placeholder={view.kind === "working" ? "Add something while I work..." : "Say it any way you like"} busy={saying} big={false} onSay={(text) => void say(text)} />}
        </JobShell>
      )}
      {sealing.shown === null && job === null && view.kind === "working" && (
        <Shell tone="green">
          <Head eyebrow={view.task.by_heart > 0 ? "VENOM · By heart" : "VENOM · Working"} title={title} tone="green" onStop={stop} onOpen={open} onHide={hide} />
          <Lens task={view.task} move={view.move} vision={vision} />
          {view.held !== null && <HeldJob task={view.held} />}
          <Said lines={said} />
          <TellBar key="working" placeholder="Add something while I work..." busy={saying} big={false} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {sealing.shown === null && job === null && view.kind === "waiting" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM · Waiting" title="Waiting for you, buddy" tone="amber" onStop={stop} onOpen={open} onHide={hide} />
          <Pipe steps={view.task.checklist} tone="amber" />
          <Said lines={said} />
          <TellBar key="waiting" placeholder="Say carry on, or anything else" busy={saying} big={false} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {sealing.shown === null && job === null && view.kind === "ask" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM needs you" title={view.question.question} tone="amber" whole onStop={stop} onOpen={open} onHide={hide} />
          <Pipe steps={view.task.checklist} tone="amber" />
          <Choices
            choices={view.question.choices}
            picked={picked}
            onPick={(choice) => {
              setPicked(choice);
              void say(choice);
            }}
          />
          <TellBar key="ask" placeholder="Or say it any way you like" busy={saying} big={false} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {sealing.shown === null && job === null && view.kind === "pause" && (
        <Shell tone={pauseLook[view.stage].tone}>
          <Head eyebrow={pauseLook[view.stage].eyebrow} title={view.question.question} tone={pauseLook[view.stage].tone} onStop={stop} onOpen={open} onHide={hide} />
          <Pipe steps={view.task.checklist} tone={pauseLook[view.stage].tone} />
          <Pause
            stage={view.stage}
            choices={view.question.choices}
            picked={picked}
            onPick={(choice) => {
              setPicked(choice);
              void say(choice);
            }}
          />
          <TellBar key={`pause-${view.stage}`} placeholder="Or tell me anything" busy={saying} big={false} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {sealing.shown === null && job === null && view.kind === "stuck" && (
        <Shell tone="amber">
          <Head eyebrow={stuckLook(view.stuck).eyebrow} title={stuckLook(view.stuck).title} tone="amber" onStop={view.stuck.reason === "big_job" ? null : stop} onOpen={open} onHide={hide} />
          {view.stuck.reason === "big_job" ? <Asked words={view.task.request_text} /> : <Pipe steps={view.task.checklist} tone="amber" />}
          <Stuck
            stuck={view.stuck}
            choices={view.question.choices}
            picked={picked}
            onStop={stop}
            onPick={(choice) => {
              setPicked(choice);
              void say(choice);
            }}
          />
        </Shell>
      )}
      {sealing.shown === null && job === null && view.kind === "confirm" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM needs you" title={view.title} tone="amber" onStop={stop} onOpen={open} onHide={hide} />
          {view.move.detail !== null && (
            <div className="glass relative flex items-start gap-2.5 rounded-2xl px-3.5 py-3">
              <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-green-300 light:text-[#0b7a31]" />
              <span className="line-clamp-3 text-[14.5px] leading-snug text-ink">{view.move.detail}</span>
            </div>
          )}
          <Pipe steps={view.task.checklist} tone="amber" />
          <Decide busy={tasks.sending.has(view.move.id)} onAnswer={(answer) => void tasks.answerMove(view.task.id, view.move.id, answer)} />
          {view.website && settings !== null && (
            <button type="button" onClick={() => void alwaysFine()} className="relative -mt-1 flex items-center justify-center gap-1.5 text-[13px] text-ink-muted hover:text-green-300">
              <Icon name="globe" className="h-3.5 w-3.5 text-green-300" />
              Always fine for websites
            </button>
          )}
        </Shell>
      )}
    </div>
  );
}
