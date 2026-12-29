import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VenomBridge } from "../../../shared/bridge.ts";
import type { CoverAct, CoverView, LiveAct } from "../../../shared/build-view.ts";
import type { BoxLook } from "../box-model.ts";
import { coverNow, miniWords, spentWords } from "../box-view.ts";
import { CoverScene, ringColors, type CoverSceneView } from "../cover-scene.ts";
import { useTheme } from "../use-theme.ts";
import { boxColor } from "../world-view.ts";
import { Icon } from "./Icon.tsx";
import "../cover.css";

type CoverBridge = Pick<VenomBridge, "cover" | "onCover" | "coverAct">;

const rings: Record<LiveAct, number> = { think: 0, read: 0, write: 1, run: 2, look: 3 };
const graceMs = 1300;
const wakePixels = 70;

function lookOf({ tone, build }: CoverView): BoxLook {
  const pieces = build.parts.reduce((sum, part) => sum + part.total, 0);
  const finished = build.parts.reduce((sum, part) => sum + part.done, 0);
  const paused = build.held !== "no";
  return { name: build.name, ...boxColor(tone), pieces: Math.max(1, pieces), finished, working: !paused, percent: build.percent, key: { word: paused ? "Paused" : "Working", press: null, tone: paused ? "wait" : "go" } };
}

export function Stage({ view, theme, ring }: { readonly view: CoverView; readonly theme: string; readonly ring?: number | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<CoverScene | null>(null);
  const seen: CoverSceneView = { look: lookOf(view), ring: ring === undefined ? rings[coverNow(view.build).act] : ring, moving: view.build.held !== "yes" };
  const held = useRef(seen);
  held.current = seen;

  useEffect(() => {
    if (canvas.current === null) {
      return;
    }
    try {
      const made = new CoverScene(canvas.current);
      scene.current = made;
      return () => {
        scene.current = null;
        made.close();
      };
    } catch {
      return;
    }
  }, []);

  const sight = useMemo(() => JSON.stringify([theme, seen]), [seen, theme]);
  useEffect(() => scene.current?.show(held.current), [sight]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

function Full({ view, theme, onAct }: { readonly view: CoverView; readonly theme: string; readonly onAct: (act: CoverAct) => void }) {
  const { build } = view;
  const { act, word, detail } = coverNow(build);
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
    if (paused) {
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
  }, [onAct, paused]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => event.key === "Escape" && onAct("aside");
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [onAct]);

  return (
    <main className={paused ? "cover cover-paused" : "cover"} onClick={() => onAct("aside")}>
      <Stage view={view} theme={theme} />
      <section aria-label="The job at work" onClick={(event) => event.stopPropagation()}>
        <h1>
          <i style={{ background: paused ? "#ffb020" : ringColors[rings[act]] }} aria-hidden="true" />
          <span aria-live="polite">{word}</span>
          {build.live !== null && <time>{spentWords(now - build.live.began)}</time>}
        </h1>
        <p title={detail}>{detail}</p>
        <div>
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

export function JobCover({ bridge }: { readonly bridge: CoverBridge }) {
  const { theme } = useTheme();
  const [view, setView] = useState<CoverView | null>(null);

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
  if (view.size === "full") {
    return <Full view={view} theme={theme} onAct={act} />;
  }
  const words = miniWords(view.build);
  return (
    <button type="button" className={words === "Working" ? "mini mini-working" : "mini"} title={view.build.name} aria-label={`${view.build.name}: ${words}. Show it`} onClick={() => act("open")}>
      <b>{view.build.percent}%</b>
      <span>{words}</span>
      {words === "Paused" && <Icon name="play" className="h-4 w-4" />}
    </button>
  );
}
