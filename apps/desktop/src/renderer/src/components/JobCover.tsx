import { useCallback, useEffect, useState } from "react";
import type { VenomBridge, Vision } from "../../../shared/bridge.ts";
import type { CoverAct, CoverHands, CoverShown, CoverView, LiveAct } from "../../../shared/build-view.ts";
import { actOf } from "../act-words.ts";
import type { BoxLook } from "../box-model.ts";
import { coverNow, miniWords, plannedWords, spentWords } from "../box-view.ts";
import { confirmTitle } from "../companion-state.ts";
import { buildLook } from "../cover-look.ts";
import { ringColors } from "../cover-scene.ts";
import { useSealed } from "../use-sealed.ts";
import { useTheme } from "../use-theme.ts";
import { useVision } from "../use-vision.ts";
import { CoverStage } from "./CoverStage.tsx";
import { Icon } from "./Icon.tsx";
import { JobNotice } from "./JobNotice.tsx";
import { SealedBody, useSealing } from "./SealedCard.tsx";
import "../cover.css";

const rings: Record<LiveAct, number> = { think: 0, read: 0, write: 1, run: 2, look: 3 };
const handRings = { looking: 3, thinking: 0, moving: 2 } as const;
const graceMs = 1300;
const wakePixels = 70;

function lookOf({ tone, build }: CoverView): BoxLook {
  const paused = build.held !== "no";
  return buildLook(build.name, tone, build, { word: paused ? "Paused" : "Working", press: null, tone: paused ? "wait" : "go" });
}

interface Now {
  readonly ring: number;
  readonly word: string;
  readonly detail: string;
}

function handsNow({ task, moves }: CoverHands, vision: Vision | null): Now {
  if (task.asking !== null) {
    return { ring: 0, word: "You have the computer", detail: "I go on when you leave the mouse and keyboard" };
  }
  const { state, verb, what } = actOf(moves.at(-1) ?? null, vision);
  const at = task.checklist.findIndex((step) => step.state === "now");
  const step = task.checklist[at];
  return { ring: handRings[state], word: what === null ? verb : `${verb} ${what}`, detail: step === undefined ? (task.title ?? "") : `Step ${at + 1} of ${task.checklist.length}: ${step.words}` };
}

function nowOf({ build, hands }: CoverView, vision: Vision | null): Now {
  const { act, word, detail } = coverNow(build);
  return hands === null || build.held !== "no" ? { ring: rings[act], word, detail } : handsNow(hands, vision);
}

function Full({ bridge, view, theme, onAct }: { readonly bridge: VenomBridge; readonly view: CoverView; readonly theme: string; readonly onAct: (act: CoverAct) => void }) {
  const { build, hands } = view;
  const { ring, word, detail } = nowOf(view, useVision(bridge, hands?.task.id ?? null));
  const { ask, seal } = useSealed(bridge);
  const sealing = useSealing(ask, seal);
  const deciding = hands !== null && hands.task.status === "awaiting_confirmation" ? hands.moves.findLast((move) => move.status === "asking") : undefined;
  const behind = hands !== null || build.live?.hands != null;
  const paused = build.held !== "no";
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (build.held === "yes") {
      setNow(Date.now());
      return;
    }
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, [build.held]);

  useEffect(() => {
    if (paused || behind) {
      return;
    }
    const began = performance.now();
    let from: readonly [number, number] | null = null;
    const move = (event: PointerEvent) => {
      if (performance.now() - began < graceMs) {
        return;
      }
      from ??= [event.screenX, event.screenY];
      if (Math.hypot(event.screenX - from[0], event.screenY - from[1]) > wakePixels) {
        onAct("hold");
      }
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [behind, onAct, paused]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && onAct("aside");
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [onAct]);

  return (
    <main className={behind ? "cover cover-behind" : paused ? "cover cover-paused" : "cover"} onClick={() => !behind && onAct("aside")}>
      <CoverStage look={lookOf(view)} ring={ring} moving={build.held !== "yes"} theme={theme} />
      <section aria-label="The job at work" onClick={(event) => event.stopPropagation()} onMouseEnter={() => onAct("touch")} onMouseLeave={() => onAct("leave")}>
        {sealing.shown !== null && (
          <article>
            <h2>{sealing.sealed ? "Filled in. I carry on." : sealing.shown.asking}</h2>
            <SealedBody sealing={sealing} compact />
          </article>
        )}
        {sealing.shown === null && deciding !== undefined && (
          <article>
            <h2>{confirmTitle(deciding)}</h2>
            {deciding.detail !== null && <p>{deciding.detail}</p>}
            <div className="cover-keys">
              <button type="button" onClick={() => void bridge.confirmMove(deciding.task_id, deciding.id, "decline")}>
                No
              </button>
              <button type="button" className="cover-go cover-wide" onClick={() => void bridge.confirmMove(deciding.task_id, deciding.id, "approve")}>
                Yes, do it
              </button>
            </div>
          </article>
        )}
        <h1>
          <i style={{ background: paused ? "#ffb020" : ringColors[ring] }} aria-hidden="true" />
          <span aria-live="polite">{word}</span>
          {build.live !== null && <time>{spentWords(now - build.live.began)}</time>}
        </h1>
        <p title={detail}>{detail}</p>
        {view.by !== null && <small>Started by {plannedWords[view.by]}</small>}
        <div className="cover-keys">
          <button type="button" className={paused ? "cover-go cover-wide" : "cover-wide"} onClick={() => onAct(paused ? "resume" : "hold")}>
            {paused ? "Resume" : "Pause"}
          </button>
          <button type="button" title="VENOM goes on in the corner while you use the computer" onClick={() => onAct("corner")}>
            Step aside
          </button>
          <button type="button" onClick={() => onAct("stop")}>
            Stop
          </button>
        </div>
      </section>
    </main>
  );
}

export function JobCover({ bridge }: { readonly bridge: VenomBridge }) {
  const { theme } = useTheme();
  const [view, setView] = useState<CoverShown | null>(null);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.overflow = "hidden";
    let heard = false;
    const leave = bridge.onCover((next) => {
      heard = true;
      setView(next);
    });
    void bridge.cover().then((next) => !heard && setView(next), () => undefined);
    return leave;
  }, [bridge]);

  const act = useCallback((what: CoverAct) => void bridge.coverAct(what), [bridge]);

  if (view === null) {
    return null;
  }
  if (view.size === "notice") {
    return <JobNotice notice={view} theme={theme} onAct={act} />;
  }
  if (view.size === "full") {
    return <Full bridge={bridge} view={view} theme={theme} onAct={act} />;
  }
  const words = miniWords(view.build);
  return (
    <button type="button" className={words === "Working" ? "mini mini-working" : "mini"} title={view.by === null ? view.build.name : `${view.build.name}, started by ${plannedWords[view.by]}`} aria-label={`${view.build.name}: ${words}. Show it`} onClick={() => act("open")} onMouseEnter={() => act("touch")} onMouseLeave={() => act("leave")}>
      <b>{view.build.percent}%</b>
      <span>{words}</span>
      {view.by !== null && <small>{view.by === "plan" ? "Your plan" : "Your queue"}</small>}
      {words === "Paused" && <Icon name="play" className="h-4 w-4" />}
    </button>
  );
}
