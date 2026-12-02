import type { ChecklistStep, SafetySettings, Task } from "@venom/contracts";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { ConnectionState, VenomBridge } from "../../../shared/bridge.ts";
import { companionView, finishedChecklist, type CompanionView } from "../companion-state.ts";
import { movesOf } from "../tasks-state.ts";
import { useTasks } from "../use-tasks.ts";
import { Emblem } from "./Emblem.tsx";
import { Icon } from "./Icon.tsx";

type Tone = "green" | "amber";

function useConnection(bridge: VenomBridge): ConnectionState {
  const [state, setState] = useState<ConnectionState>("connecting");
  useEffect(() => {
    let active = true;
    void bridge.connection().then((current) => active && setState(current));
    const stop = bridge.onConnection((current) => active && setState(current));
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);
  return state;
}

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

function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return now;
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

function Head({ eyebrow, title, tone, onStop, onOpen }: { readonly eyebrow: string; readonly title: string; readonly tone: Tone; readonly onStop: (() => void) | null; readonly onOpen: () => void }) {
  return (
    <div className="relative flex items-center gap-3.5">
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
        <h1 className="line-clamp-3 text-[17px] leading-snug font-semibold text-white">{title}</h1>
      </div>
      {onStop !== null && (
        <button type="button" onClick={onStop} aria-label="Stop" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 text-white/70 transition-colors hover:border-red-400/60 hover:text-red-300">
          <Icon name="stop" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function SayIt({ placeholder, onSay, busy }: { readonly placeholder: string; readonly onSay: (text: string) => void; readonly busy: boolean }) {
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
    <form onSubmit={submit} className="relative flex items-center gap-2 rounded-full border border-white/12 bg-black/50 py-1.5 pr-1.5 pl-4 shadow-[inset_0_1px_10px_rgba(0,0,0,0.6)] focus-within:border-green-400/50">
      <input
        ref={field}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={placeholder}
        maxLength={2000}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-white/35"
      />
      <button type="submit" disabled={busy || text.trim().length === 0} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-400 text-black shadow-[0_0_18px_-2px_rgba(31,242,92,0.9)] transition-opacity disabled:opacity-40">
        <Icon name="send" className="h-4 w-4" />
      </button>
    </form>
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

function minutes(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function Done({ view, onOpen }: { readonly view: Extract<CompanionView, { kind: "done" }>; readonly onOpen: () => void }) {
  const { task, ok, seconds } = view;
  const words = task.result ?? (ok ? "All done." : "I could not finish this one, buddy.");
  return (
    <Shell tone={ok ? "green" : "amber"}>
      <button type="button" onClick={onOpen} className="relative flex items-center gap-3.5 text-left">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-black ${ok ? "bg-green-400 shadow-[0_0_30px_-2px_rgba(31,242,92,0.95)]" : "bg-status-wait"}`}>
          <Icon name={ok ? "check" : "warning"} className="h-6 w-6" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`hud text-[9.5px] ${ok ? "text-green-300" : "text-status-wait"}`}>{ok ? `Done · ${minutes(seconds)}` : "Stopped"}</span>
          <span className="line-clamp-4 text-[14.5px] leading-snug text-white">{words}</span>
        </span>
      </button>
      <Checklist steps={finishedChecklist(task.checklist, ok)} />
    </Shell>
  );
}

export function Companion({ bridge }: { readonly bridge: VenomBridge }) {
  const connection = useConnection(bridge);
  const deviceId = useDeviceId(bridge);
  const tasks = useTasks(bridge, connection);
  const now = useNow(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [saying, setSaying] = useState(false);
  const [settings, setSettings] = useState<SafetySettings | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const view = deviceId === null ? ({ kind: "hidden" } as const) : companionView(tasks.state.tasks.values(), (taskId) => movesOf(tasks.state, taskId), deviceId, now);
  const task: Task | null = view.kind === "hidden" ? null : view.task;
  const question = view.kind === "ask" ? view.question.question : null;
  const { loadMoves } = tasks;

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

  const asking = view.kind === "ask" || view.kind === "confirm";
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
    await bridge.send(text);
    setSaying(false);
  };
  const open = () => void bridge.companionOpen();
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

  return (
    <div ref={root} className="inline-flex p-3 select-none">
      {view.kind === "working" && (
        <Shell tone="green">
          <Head eyebrow="VENOM · Watching" title={view.task.request_text} tone="green" onStop={stop} onOpen={open} />
          <Checklist steps={view.task.checklist} />
          {view.doing !== null && <p className="relative -mt-1 line-clamp-2 text-[12.5px] text-white/45">{view.doing}</p>}
        </Shell>
      )}
      {view.kind === "waiting" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM · Waiting" title="Waiting for you, buddy" tone="amber" onStop={stop} onOpen={open} />
          <Checklist steps={view.task.checklist} />
          <SayIt placeholder="Say carry on, or anything else" busy={saying} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {view.kind === "ask" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM needs you" title={view.question.question} tone="amber" onStop={stop} onOpen={open} />
          <Checklist steps={view.task.checklist} />
          <Choices
            choices={view.question.choices}
            picked={picked}
            onPick={(choice) => {
              setPicked(choice);
              void say(choice);
            }}
          />
          <SayIt placeholder="Or say it any way you like" busy={saying} onSay={(text) => void say(text)} />
        </Shell>
      )}
      {view.kind === "confirm" && (
        <Shell tone="amber">
          <Head eyebrow="VENOM needs you" title={view.title} tone="amber" onStop={stop} onOpen={open} />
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
      {view.kind === "done" && <Done view={view} onOpen={open} />}
    </div>
  );
}
