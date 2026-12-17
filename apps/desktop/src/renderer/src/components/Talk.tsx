import type { Task, TaskMove, Thumbnail } from "@venom/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { VenomBridge } from "../../../shared/bridge.ts";
import { workedFor } from "../act-words.ts";
import { companionView, lastTalk, talkDuring } from "../companion-state.ts";
import type { ConversationStore } from "../conversation-store.ts";
import { headView, type HeadChoice } from "../head-view.ts";
import { orbWords, talkLook } from "../talk-words.ts";
import { movesOf } from "../tasks-state.ts";
import type { useTasks } from "../use-tasks.ts";
import { useVoice } from "../use-voice.ts";
import { loudness } from "../voice/sound.ts";
import { Face } from "./Head.tsx";
import { Icon } from "./Icon.tsx";

const bars = [0.4, 0.72, 1, 0.62, 0.84, 0.46];

export interface TalkProps {
  readonly bridge: VenomBridge;
  readonly store: StoreApi<ConversationStore>;
  readonly tasks: ReturnType<typeof useTasks>;
  readonly computer: { readonly id: string; readonly name: string } | null;
  readonly onClose: () => void;
  readonly onType: () => void;
}

function Bars() {
  const place = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      for (const [index, bar] of [...(place.current?.children ?? [])].entries()) {
        (bar as HTMLElement).style.transform = `scaleY(${0.25 + 0.75 * Math.min(1, loudness.now * 1.4) * (bars[index] ?? 1)})`;
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <span ref={place} className="flex h-9 items-center gap-[5px]" aria-hidden="true">
      {bars.map((_, index) => (
        <span key={index} className="h-9 w-1 rounded-full bg-[#032010]" />
      ))}
    </span>
  );
}

function JobRow({ task, move, picture, onStop }: { readonly task: Task; readonly move: TaskMove | null; readonly picture: Thumbnail | null; readonly onStop: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="talk-side mx-4 flex items-center gap-3 rounded-[22px] p-2.5">
      {picture === null ? (
        <span className="grid h-14 w-14 shrink-0 place-items-center text-green-300 light:text-[#0b7a31]">
          <Icon name="eye" className="h-6 w-6" />
        </span>
      ) : (
        <img src={`data:image/jpeg;base64,${picture}`} alt="What VENOM sees on the computer" className="h-14 w-[88px] shrink-0 rounded-[13px] object-cover" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-[15px] leading-tight font-semibold text-ink">{move?.intent ?? "Looking at the screen"}</span>
        <span className="talk-soft text-[13px] tabular-nums">{workedFor(task.created_at, now)}</span>
      </span>
      <button type="button" onClick={onStop} aria-label="Stop the job" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-red-500/15 text-red-400 transition-transform active:scale-90">
        <Icon name="stop" className="h-5 w-5" />
      </button>
    </div>
  );
}

export function Talk({ bridge, store, tasks, computer, onClose, onType }: TalkProps) {
  const messages = useStore(store, (state) => state.messages);
  const answers = useStore(store, (state) => state.answers);
  const { state, stopTask, answerMove, loadMoves } = tasks;
  const live = companionView(
    state.tasks.values(),
    (taskId) => movesOf(state, taskId),
    computer?.id ?? "",
    (list) => lastTalk(messages, answers, list),
    (open) => talkDuring(messages, answers, open),
  );
  const task = live.kind === "hidden" || live.kind === "ready" ? null : live.task;
  const working = task !== null;
  const line = headView(live, true)?.line ?? null;
  const { call, press, end, wait } = useVoice(bridge, line, working, true, "phone");
  const [said, setSaid] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const look = talkLook(live, call, said, told);

  useEffect(() => {
    press();
    return end;
  }, [press, end]);

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) {
        (working ? wait : end)();
      }
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [working, wait, end]);

  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let left = false;
    navigator.wakeLock?.request("screen").then(
      (held) => {
        lock = held;
        if (left) {
          void held.release();
        }
      },
      () => undefined,
    );
    return () => {
      left = true;
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    if (call.heard !== null) {
      setSaid(call.heard);
    }
  }, [call.heard]);

  useEffect(() => {
    if (call.phase === "speaking" || call.phase === "listening") {
      setTold(line?.key ?? null);
    }
  }, [call.phase, line?.key]);

  useEffect(() => {
    if (task !== null) {
      loadMoves(task.id);
    }
  }, [task?.id, task?.status, loadMoves]);

  const choose = useCallback(
    (choice: HeadChoice) => {
      wait();
      if (choice.kind === "say") {
        void bridge.send(choice.words, true);
      } else if (live.kind === "confirm" && (choice.kind === "approve" || choice.kind === "decline")) {
        void answerMove(live.task.id, live.move.id, choice.kind);
      }
    },
    [bridge, live, wait, answerMove],
  );

  const listening = call.phase === "listening";
  return (
    <div role="dialog" aria-modal="true" aria-label="Talk to VENOM" className="talk fixed inset-0 z-50 flex animate-rise flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <p className="talk-soft m-0 flex items-center justify-center gap-2 pt-5 text-[14px] font-medium">
        {computer !== null && <span className="led h-2 w-2 rounded-full" />}
        {computer === null ? "No computer is connected" : `Connected to ${computer.name}`}
      </p>
      <div className="grid shrink-0 place-items-center">
        <Face mode={look.mode} className="h-[min(40vh,300px)] w-full max-w-[400px]" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-7 pb-4 text-center">
        {look.heard !== null && <p className="talk-soft m-0 text-[15.5px] leading-snug">{`"${look.heard}"`}</p>}
        <p aria-live="polite" className={`m-0 whitespace-pre-line text-ink ${look.words.length > 140 ? "text-[17px] leading-relaxed" : "text-[23px] leading-tight font-semibold text-balance"}`}>
          {look.words}
        </p>
        {look.choices.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            {look.choices.map((choice) => (
              <button key={choice.words} type="button" onClick={() => choose(choice)} className={`min-h-12 max-w-full rounded-full px-5 text-[16px] font-semibold transition-transform active:scale-95 ${choice.kind === "approve" ? "glossy" : "talk-side text-ink"}`}>
                {choice.words}
              </button>
            ))}
          </div>
        )}
      </div>
      {live.kind === "working" && <JobRow task={live.task} move={live.move} picture={state.pictures.get(live.task.id) ?? null} onStop={() => void stopTask(live.task.id)} />}
      <div className="flex shrink-0 items-center justify-center gap-9 pt-5 pb-2">
        <button type="button" onClick={onType} aria-label="Type instead" className="talk-side grid h-14 w-14 place-items-center rounded-full text-ink transition-transform active:scale-90">
          <Icon name="keyboard" className="h-6 w-6" />
        </button>
        <button type="button" onClick={listening && working ? wait : press} disabled={call.phase === "hearing"} aria-label={listening ? "Stop listening" : "Speak"} className={`talk-orb grid h-[84px] w-[84px] place-items-center rounded-full transition-transform active:scale-95 ${listening ? "talk-orb-on" : ""}`}>
          {listening ? <Bars /> : <Icon name="mic" className="h-9 w-9" />}
        </button>
        <button type="button" onClick={onClose} aria-label="End the talk" className="talk-side grid h-14 w-14 place-items-center rounded-full text-ink transition-transform active:scale-90">
          <Icon name="cross" className="h-5 w-5" />
        </button>
      </div>
      <p className="talk-soft m-0 shrink-0 pb-5 text-center text-[13.5px]">{orbWords(call, working)}</p>
    </div>
  );
}
