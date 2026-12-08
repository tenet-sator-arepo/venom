import { pauseLimits, type ChecklistStep, type Message, type PauseStage, type SafetySettings, type StuckBrain, type Task } from "@venom/contracts";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useStore } from "zustand";
import type { VenomBridge } from "../../../shared/bridge.ts";
import { answerWords, jobTitle, tookWords } from "../chat-folds.ts";
import { companionView, lastTalk, saidDuring, type Talk } from "../companion-state.ts";
import { createConversation, type Scheduler } from "../conversation-store.ts";
import { movesOf } from "../tasks-state.ts";
import { useTasks } from "../use-tasks.ts";
import { Emblem } from "./Emblem.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { EngineSwitch, stuckChoices, stuckLook } from "./StuckBrain.tsx";

type Tone = "green" | "amber";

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

function Checklist({ steps }: { readonly steps: readonly ChecklistStep[] }) {
  if (steps.length === 0) {
    return null;
  }
  return (
    <ol className="relative flex flex-col gap-0.5 rounded-2xl border border-white/8 bg-white/[0.025] px-3.5 py-2">
      {steps.map((step, index) => (
        <li key={`${index}-${step.words}`} className="relative flex items-center gap-3 py-1.5">
          {index < steps.length - 1 && <span className={`absolute top-[26px] left-[11px] h-[calc(100%-14px)] w-px ${step.state === "done" ? "bg-green-400/60" : "bg-white/10"}`} />}
          {step.state === "done" && (
            <span className="grid h-[23px] w-[23px] shrink-0 place-items-center rounded-full bg-green-400 text-black shadow-[0_0_14px_-2px_rgba(31,242,92,0.9)]">
              <Icon name="check" className="h-3 w-3" />
            </span>
          )}
          {step.state === "now" && (
            <span className="relative grid h-[23px] w-[23px] shrink-0 place-items-center rounded-full border-2 border-status-wait">
              <span className="absolute inset-0 animate-ping rounded-full border border-status-wait/60" />
              <span className="h-2 w-2 rounded-full bg-status-wait" />
            </span>
          )}
          {step.state === "next" && <span className="h-[23px] w-[23px] shrink-0 rounded-full border border-white/20" />}
          <span className={`text-[14px] ${step.state === "done" ? "text-white/55 line-through decoration-white/25" : step.state === "now" ? "font-semibold text-white" : "text-white/45"}`}>{step.words}</span>
        </li>
      ))}
    </ol>
  );
}

function Shell({ tone, children }: { readonly tone: Tone; readonly children: ReactNode }) {
  const sweep = tone === "amber" ? "rgba(242,196,109,0.95)" : "rgba(77,255,124,0.95)";
  return (
    <section className={`relative isolate w-[400px] overflow-hidden rounded-[30px] p-px ${tone === "amber" ? "shadow-[0_0_60px_-18px_rgba(242,196,109,0.85)]" : "shadow-[0_0_50px_-20px_rgba(31,242,92,0.9)]"}`}>
      <span className="absolute inset-0 bg-white/[0.08]" />
      <span
        className="absolute top-1/2 left-1/2 aspect-square w-[170%] -translate-x-1/2 -translate-y-1/2 animate-sweep"
        style={{ background: `conic-gradient(from 0deg, transparent 0deg, ${sweep} 50deg, rgba(77,255,124,0.9) 95deg, transparent 140deg, transparent 360deg)` }}
      />
      <div className="relative flex flex-col gap-4 rounded-[29px] bg-[#050906]/[0.97] p-5">
        <span className="pointer-events-none absolute -top-20 -right-12 h-48 w-48 rounded-full bg-green-500/[0.16] blur-3xl" />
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
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.03] text-white/65 transition-colors ${danger ? "hover:border-red-400/60 hover:text-red-300" : "hover:border-green-400/50 hover:text-green-200"}`}
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

interface HeadProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly tone: Tone;
  readonly onStop: (() => void) | null;
  readonly onOpen: () => void;
  readonly onHide: () => void;
}

function Head({ eyebrow, title, tone, onStop, onOpen, onHide }: HeadProps) {
  return (
    <div className="relative flex items-center gap-3">
      <button type="button" onClick={onOpen} className="shrink-0 rounded-full" aria-label="Open VENOM">
        <Emblem size={44} alive />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`hud flex items-center gap-2 text-[9.5px] ${tone === "amber" ? "text-status-wait" : "text-green-300"}`}>
          <span className="relative flex h-2 w-2">
            <span className={`absolute inset-0 animate-ping rounded-full ${tone === "amber" ? "bg-status-wait/70" : "bg-green-400/70"}`} />
            <span className={`relative h-2 w-2 rounded-full ${tone === "amber" ? "bg-status-wait" : "bg-green-400"}`} />
          </span>
          {eyebrow}
        </span>
        <h1 className="line-clamp-3 text-[16.5px] leading-snug font-semibold text-white">{title}</h1>
      </div>
      {onStop !== null && <Round icon="stop" label="Stop" onClick={onStop} danger />}
      <Round icon="down" label="Hide in the tray" onClick={onHide} />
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
      className={`relative flex items-center gap-2 rounded-full border border-green-400/40 bg-black/60 py-1.5 pr-1.5 pl-4 shadow-[0_0_24px_-10px_rgba(31,242,92,0.9),inset_0_1px_10px_rgba(0,0,0,0.6)] focus-within:border-green-400/70 ${big ? "min-h-[56px]" : ""}`}
    >
      <input
        ref={field}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        maxLength={2000}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-white/40"
      />
      <button type="submit" disabled={busy || text.trim().length === 0} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-400 text-black shadow-[0_0_18px_-2px_rgba(31,242,92,0.9)] transition-opacity disabled:opacity-40">
        <Icon name="send" className="h-4 w-4" />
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
          <span className={`line-clamp-3 max-w-[85%] rounded-2xl px-3 py-1.5 text-[12.5px] ${message.speaker === "user" ? "bg-white/[0.07] text-white/85" : "border border-green-400/25 bg-green-400/[0.06] text-green-100"}`}>{message.text}</span>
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
      <span className="hud text-[9px] text-white/40">I can see</span>
      <div className="grid grid-cols-2 gap-2">
        {choices.map((choice) => (
          <button
            key={choice}
            type="button"
            disabled={picked !== null}
            onClick={() => onPick(choice)}
            className={`truncate rounded-2xl border px-3 py-2.5 text-left text-[13.5px] transition-colors ${picked === choice ? "border-green-400/80 bg-green-400/[0.10] text-white shadow-[0_0_26px_-8px_rgba(31,242,92,0.95)]" : picked !== null ? "border-white/8 text-white/40" : "border-white/10 bg-white/[0.035] text-white hover:border-green-400/50"}`}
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
      <div className="flex items-center justify-between text-[12.5px] text-white/55">
        <span>Carrying on by myself in</span>
        <span className="font-mono text-[15px] font-semibold text-green-300">{Math.ceil(left / 1000)} s</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
        <div className="h-full rounded-full bg-linear-to-r from-green-500 to-green-300 shadow-[0_0_12px_rgba(77,255,124,0.9)] transition-[width] duration-100 ease-linear" style={{ width: `${(left / (pauseLimits.countdownSeconds * 1000)) * 100}%` }} />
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
        <div className="relative flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.025] px-3.5 py-3">
          <Icon name={stage === "held" ? "hourglass" : "mouse"} className="h-4 w-4 shrink-0 text-status-wait" />
          <span className="text-[13px] leading-snug text-white/70">{note}</span>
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
            className={`flex flex-1 items-center justify-center gap-2 rounded-full disabled:opacity-50 ${big ? "h-13 text-[14.5px]" : "h-11 text-[13.5px]"} ${index > 0 ? `bg-linear-to-b from-green-300 to-green-500 font-semibold text-black ${big ? "shadow-[0_0_30px_-4px_rgba(31,242,92,0.95)]" : ""}` : "border border-white/12 bg-white/[0.035] text-white/80"}`}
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
    <div className="relative flex items-start gap-2.5 rounded-2xl border border-white/8 bg-white/[0.025] px-3.5 py-3">
      <Icon name="chat" className="mt-0.5 h-4 w-4 shrink-0 text-white/40" />
      <span className="line-clamp-2 text-[13.5px] leading-snug text-white/80">{words}</span>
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
      {look.why !== null && <p className="px-1 text-[12.5px] leading-snug text-white/50">{look.why}</p>}
      {switching !== null && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onPick(switching)}
          className="flex h-13 items-center justify-center gap-2 rounded-full bg-linear-to-b from-[#ffe2a8] to-status-wait px-4 text-[14.5px] font-semibold text-black shadow-[0_0_30px_-6px_rgba(242,196,109,0.95)] disabled:opacity-50"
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
          className={`flex h-11 items-center justify-center gap-2 rounded-full border text-[13.5px] transition-colors disabled:opacity-50 ${switching === null ? "border-status-wait/60 bg-status-wait/[0.12] font-semibold text-white" : "border-white/12 bg-white/[0.035] text-white/85 hover:border-status-wait/60"}`}
        >
          <Icon name={look.keepIcon} className={look.keepIcon === "play" ? "h-3.5 w-3.5" : "h-4 w-4"} />
          {keep}
        </button>
        {!before && (
          <button
            type="button"
            disabled={onStop === null}
            onClick={() => onStop?.()}
            className="flex h-11 items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.035] text-[13.5px] text-white/70 transition-colors hover:border-red-400/60 hover:text-red-300"
          >
            <Icon name="stop" className="h-3.5 w-3.5" />
            Stop
          </button>
        )}
      </div>
    </div>
  );
}

function Finished({ task, onOpen }: { readonly task: Task; readonly onOpen: () => void }) {
  const ok = task.status === "completed";
  const words = answerWords(task) ?? (ok ? "All done." : "I could not finish this one, buddy.");
  return (
    <div className={`relative flex items-start gap-3 rounded-2xl border p-3.5 ${ok ? "border-green-400/30 bg-green-400/[0.06]" : "border-status-wait/35 bg-status-wait/[0.06]"}`}>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-black ${ok ? "bg-green-400 shadow-[0_0_24px_-2px_rgba(31,242,92,0.95)]" : "bg-status-wait"}`}>
        <Icon name={ok ? "check" : "warning"} className="h-5 w-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`hud text-[9px] ${ok ? "text-green-300" : "text-status-wait"}`}>{`${ok ? "Done" : "Stopped"} · ${timeFormat.format(new Date(task.updated_at))} · ${tookWords(task)}`}</span>
        <span className="line-clamp-5 text-[14px] leading-snug text-white">{words}</span>
      </div>
      <Round icon="eye" label="See it in VENOM" onClick={onOpen} />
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
        <span className="line-clamp-3 max-w-[85%] rounded-2xl bg-white/[0.07] px-3 py-1.5 text-[12.5px] text-white/85">{talk.asked.text}</span>
      </div>
      <div className="relative flex items-start gap-2.5 rounded-2xl border border-green-400/25 bg-green-400/[0.05] p-3">
        {words === null && talk.failure === null && (
          <span className="flex items-center gap-1.5 py-1 text-[13px] text-green-200/80">
            <span className="h-1.5 w-1.5 animate-ping rounded-full bg-green-400" />
            Thinking...
          </span>
        )}
        {talk.failure !== null && words === null && <span className="text-[13px] text-status-wait">I couldn't answer just now, buddy. Your message is safe; open VENOM to try again.</span>}
        {words !== null && (
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {reply?.document != null && (
              <span className="flex items-center gap-1.5 text-[12px] text-green-300">
                <Icon name="file" className="h-3.5 w-3.5" />
                {reply.document.title}
              </span>
            )}
            <p className="max-h-[220px] overflow-y-auto pr-1 text-[13.5px] leading-snug whitespace-pre-line text-white">{words}</p>
          </div>
        )}
        <Round icon="eye" label="See it in VENOM" onClick={onOpen} />
      </div>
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
  const view = deviceId === null ? ({ kind: "hidden" } as const) : companionView(tasks.state.tasks.values(), (taskId) => movesOf(tasks.state, taskId), deviceId, (list) => lastTalk(messages, answers, list));
  const task: Task | null = view.kind === "hidden" || view.kind === "ready" ? null : view.task;
  const question = view.kind === "ask" || view.kind === "stuck" || view.kind === "pause" ? view.question.question : null;
  const said = task === null ? [] : saidDuring(messages, task);
  const { loadMoves } = tasks;

  useEffect(() => conversation.connect(), [conversation]);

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

  const asking = view.kind === "ask" || view.kind === "stuck" || view.kind === "pause" || view.kind === "confirm";
  useLayoutEffect(() => {
    const element = root.current;
    if (element === null) {
      return;
    }
    const fit = () => void bridge.companionFit(view.kind === "hidden" ? 0 : Math.ceil(element.offsetWidth), view.kind === "hidden" ? 0 : Math.ceil(element.offsetHeight), asking);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bridge, view.kind, asking, question]);

  const say = async (text: string) => {
    setSaying(true);
    await send(text);
    setSaying(false);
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
  const title = task === null ? "" : jobTitle(task, task.request_text);

  return (
    <div ref={root} className="inline-flex p-3 select-none">
      {view.kind === "ready" && (
        <Shell tone="green">
          <Head eyebrow="VENOM · Ready" title="What's next, buddy?" tone="green" onStop={null} onOpen={open} onHide={hide} />
          {view.talk !== null ? <Conversation talk={view.talk} onOpen={open} /> : view.last !== null && <Finished task={view.last} onOpen={open} />}
          <TellBar key="ready" placeholder="Ask anything, or tell me what to do" busy={saying} big onSay={(text) => void say(text)} />
        </Shell>
      )}
      {view.kind === "working" && (
        <Shell tone="green">
          <Head eyebrow="VENOM · Working" title={title} tone="green" onStop={stop} onOpen={open} onHide={hide} />
          <Checklist steps={view.task.checklist} />
          {view.doing !== null && <p className="relative -mt-1 line-clamp-2 text-[12.5px] text-white/45">{view.doing}</p>}
          <Said lines={said} />
          <TellBar key="working" placeholder="Add something while I work..." busy={saying} big={false} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {view.kind === "waiting" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM · Waiting" title="Waiting for you, buddy" tone="amber" onStop={stop} onOpen={open} onHide={hide} />
          <Checklist steps={view.task.checklist} />
          <Said lines={said} />
          <TellBar key="waiting" placeholder="Say carry on, or anything else" busy={saying} big={false} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {view.kind === "ask" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM needs you" title={view.question.question} tone="amber" onStop={stop} onOpen={open} onHide={hide} />
          <Checklist steps={view.task.checklist} />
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
      {view.kind === "pause" && (
        <Shell tone={pauseLook[view.stage].tone}>
          <Head eyebrow={pauseLook[view.stage].eyebrow} title={view.question.question} tone={pauseLook[view.stage].tone} onStop={stop} onOpen={open} onHide={hide} />
          <Checklist steps={view.task.checklist} />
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
      {view.kind === "stuck" && (
        <Shell tone="amber">
          <Head eyebrow={stuckLook(view.stuck).eyebrow} title={stuckLook(view.stuck).title} tone="amber" onStop={view.stuck.reason === "big_job" ? null : stop} onOpen={open} onHide={hide} />
          {view.stuck.reason === "big_job" ? <Asked words={view.task.request_text} /> : <Checklist steps={view.task.checklist} />}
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
      {view.kind === "confirm" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM needs you" title={view.title} tone="amber" onStop={stop} onOpen={open} onHide={hide} />
          <Checklist steps={view.task.checklist} />
          <div className="relative flex items-center gap-2.5">
            <button
              type="button"
              aria-label="No"
              disabled={tasks.sending.has(view.move.id)}
              onClick={() => void tasks.answerMove(view.task.id, view.move.id, "decline")}
              className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.04] text-white/70 hover:border-red-400/60 hover:text-red-300"
            >
              <Icon name="cross" className="h-5 w-5" />
            </button>
            <button
              type="button"
              disabled={tasks.sending.has(view.move.id)}
              onClick={() => void tasks.answerMove(view.task.id, view.move.id, "approve")}
              className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-linear-to-b from-green-300 to-green-500 text-[15px] font-semibold text-black shadow-[0_0_30px_-4px_rgba(31,242,92,0.95)] disabled:opacity-50"
            >
              <Icon name="check" className="h-5 w-5" />
              Go
            </button>
          </div>
          {view.website && settings !== null && (
            <button type="button" onClick={() => void alwaysFine()} className="relative -mt-1 flex items-center justify-center gap-1.5 text-[12px] text-white/50 hover:text-green-200">
              <Icon name="globe" className="h-3.5 w-3.5 text-green-300/70" />
              Always fine for websites
            </button>
          )}
        </Shell>
      )}
    </div>
  );
}
