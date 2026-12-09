import type { Device, TaskMove } from "@venom/contracts";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LivePhase, LiveQuality } from "../live-screen.ts";
import { moveLook } from "../move-words.ts";
import type { ScreenKey } from "@venom/contracts";
import { closeUp, type RemoteAction, type RemoteControl } from "../remote.ts";
import { button } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { KeyPad, LiveTyping, PausedNote, PointerView, RemoteSurface, RemoteSwitch, TouchPad } from "./Remote.tsx";

type Orientation = ScreenOrientation & { readonly lock?: (orientation: "landscape") => Promise<void> };

function touchScreen(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

export interface LiveStageProps {
  readonly device: Device | null;
  readonly phase: LivePhase;
  readonly stream: MediaStream | null;
  readonly quality: LiveQuality | null;
  readonly move: TaskMove | null;
  readonly remote: RemoteControl;
  readonly onRetry: () => void;
}

function qualityWords(quality: LiveQuality | null): string | null {
  return quality === null ? null : `${quality.height}p · ${quality.fps} fps`;
}

function Corners() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-2.5 z-10">
      <span className="absolute top-0 left-0 h-5 w-5 rounded-tl-lg border-t-2 border-l-2 border-green-400 drop-shadow-[0_0_6px_rgba(34,229,95,0.8)]" />
      <span className="absolute top-0 right-0 h-5 w-5 rounded-tr-lg border-t-2 border-r-2 border-green-400 drop-shadow-[0_0_6px_rgba(34,229,95,0.8)]" />
      <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-lg border-b-2 border-l-2 border-green-400 drop-shadow-[0_0_6px_rgba(34,229,95,0.8)]" />
      <span className="absolute right-0 bottom-0 h-5 w-5 rounded-br-lg border-r-2 border-b-2 border-green-400 drop-shadow-[0_0_6px_rgba(34,229,95,0.8)]" />
    </span>
  );
}

function Waiting({ phase, name, onRetry }: { readonly phase: LivePhase; readonly name: string; readonly onRetry: () => void }) {
  if (phase === "connecting") {
    return (
      <div className="flex flex-col items-center gap-4 px-6 text-center">
        <span className="relative grid h-16 w-16 place-items-center">
          <span className="absolute inset-0 animate-spin-slow rounded-full border-2 border-green-400/15 border-t-green-400" />
          <span className="tile-green absolute inset-2.5 grid place-items-center rounded-full">
            <Icon name="screen" className="h-6 w-6" />
          </span>
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-[17px] font-bold text-[#ffffff]">Connecting to {name}</p>
          <p className="text-[14px] leading-normal text-[#ffffffa6]">The live screen opens in a moment.</p>
        </div>
      </div>
    );
  }
  if (phase === "offline") {
    return (
      <div className="flex max-w-md flex-col items-center gap-3 px-6 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-[16px] bg-[#ffffff0f] text-[#ffffffb3] shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_0_0_1px_rgba(255,255,255,0.08)]">
          <Icon name="devices" className="h-7 w-7" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-[17px] font-bold text-[#ffffff]">{name} is asleep or switched off</p>
          <p className="text-[14px] leading-normal text-[#ffffffa6]">Nothing can wake a sleeping computer from far away. Open it and start VENOM, and the live screen comes back by itself.</p>
        </div>
      </div>
    );
  }
  if (phase === "locked") {
    return (
      <div className="flex max-w-md flex-col items-center gap-3 px-6 text-center">
        <span className="glossy-amber grid h-14 w-14 place-items-center rounded-[16px]">
          <Icon name="lock" className="h-7 w-7" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-[17px] font-bold text-[#ffffff]">{name} is locked</p>
          <p className="text-[14px] leading-normal text-[#ffffffa6]">Unlock it and VENOM carries on by itself. Windows lets no app unlock it from far away, so this part is yours.</p>
        </div>
      </div>
    );
  }
  if (phase === "lost") {
    return (
      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <span className="glossy-amber grid h-14 w-14 place-items-center rounded-[16px]">
          <Icon name="wave" className="h-7 w-7" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-[17px] font-bold text-[#ffffff]">Ooh, the picture dropped</p>
          <p className="text-[14px] leading-normal text-[#ffffffa6]">I keep trying by myself, or you can try now.</p>
        </div>
        <button type="button" className={button.primary} onClick={onRetry}>
          <Icon name="retry" className="h-4 w-4" />
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 px-6 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-[16px] bg-[#ffffff0f] text-[#ffffffb3] shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_0_0_1px_rgba(255,255,255,0.08)]">
        <Icon name="screen" className="h-7 w-7" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-[17px] font-bold text-[#ffffff]">No computer to watch yet</p>
        <p className="text-[14px] leading-normal text-[#ffffffa6]">When VENOM runs on a computer, its screen shows here live.</p>
      </div>
    </div>
  );
}

function Caption({ move, look }: { readonly move: TaskMove; readonly look: (typeof moveLook)[TaskMove["status"]] }) {
  return (
    <div className="glass-strong flex items-center gap-3 rounded-full py-2 pr-4 pl-2">
      <span className="tile-green grid h-8 w-8 shrink-0 place-items-center rounded-full font-mono text-[12px] font-bold">{move.number}</span>
      <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{move.intent}</span>
      <Icon name={look.icon} className={`h-3.5 w-3.5 shrink-0 ${look.tone}`} />
    </div>
  );
}

export function LiveStage({ device, phase, stream, quality, move, remote, onRetry }: LiveStageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [full, setFull] = useState(false);
  const [hint, setHint] = useState(false);
  const [typing, setTyping] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [said, setSaid] = useState("");
  const [touch] = useState(touchScreen);
  const live = phase === "live" && stream !== null;
  const steering = live && remote.on;
  const deck = touch && steering;
  const name = device?.name ?? "the computer";
  const look = move === null ? null : moveLook[move.status];

  useEffect(() => {
    const element = video.current;
    if (element === null) {
      return;
    }
    element.srcObject = live ? stream : null;
    if (live) {
      void element.play().catch(() => undefined);
    }
  }, [live, stream, deck]);

  useEffect(() => {
    if (!steering) {
      setHint(false);
      setTyping(false);
      setZoomed(false);
      setSaid("");
      return;
    }
    setHint(true);
    const timer = window.setTimeout(() => setHint(false), 4500);
    return () => window.clearTimeout(timer);
  }, [steering]);

  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  function toggleFull() {
    if (document.fullscreenElement === stage.current) {
      void document.exitFullscreen();
      return;
    }
    void stage.current
      ?.requestFullscreen()
      .then(() => (navigator.maxTouchPoints > 0 ? (screen.orientation as Orientation).lock?.("landscape") : undefined))
      .catch(() => undefined);
  }

  function keepTyping() {
    if (typing && document.activeElement !== field.current) {
      field.current?.focus();
    }
  }

  function act(action: RemoteAction) {
    remote.send(action);
    if (action.kind === "click" || action.kind === "double" || action.kind === "right") {
      setSaid("");
      keepTyping();
    }
  }

  function press(key: ScreenKey) {
    remote.send({ kind: "key", key });
    if (key === "backspace") {
      setSaid((current) => [...current].slice(0, -1).join(""));
    }
    if (key === "enter" || key === "escape" || key === "tab") {
      setSaid("");
    }
    keepTyping();
  }

  function toggleTyping() {
    if (typing && document.activeElement !== field.current) {
      field.current?.focus();
      return;
    }
    if (!typing) {
      setZoomed(true);
    }
    setTyping(!typing);
  }

  const zoom = zoomed ? closeUp : 1;
  const rail = steering && full;
  const pad = (
    <KeyPad
      remote={remote}
      typing={typing}
      zoomed={zoomed}
      rail={rail}
      onTyping={toggleTyping}
      onZoom={() => setZoomed((on) => !on)}
      onKey={press}
      onLeave={rail ? toggleFull : null}
    />
  );
  const typer = <LiveTyping field={field} remote={remote} name={name} said={said} onSaid={setSaid} />;
  const words = qualityWords(quality);

  const body = (
    <div
      className={
        deck
          ? "fixed inset-0 z-[60] flex flex-col gap-3 bg-base bg-[radial-gradient(ellipse_at_50%_120%,rgba(31,242,92,0.14),transparent_60%)] px-3 pt-[max(env(safe-area-inset-top),12px)] pb-[max(env(safe-area-inset-bottom),12px)]"
          : "flex min-w-0 flex-col gap-3"
      }
    >
      {steering && !full && deck && <PausedNote remote={remote} />}
      <div
        ref={stage}
        className={`relative isolate shrink-0 overflow-hidden bg-[#030806] ${full ? "flex h-full w-full gap-2 bg-black p-0" : "rounded-panel shadow-[0_0_0_1.5px_rgba(45,240,106,0.75),0_0_30px_-6px_rgba(34,229,95,0.6)] light:shadow-[0_0_0_1.5px_#5fd88a,0_14px_34px_-16px_rgba(20,100,50,0.6)]"} ${live || full ? "" : "min-h-[300px] sm:min-h-0"}`}
      >
        <div className={`relative isolate min-w-0 flex-1 overflow-hidden ${full ? "h-full" : ""}`}>
          <video
            ref={video}
            muted
            playsInline
            aria-label={`The screen of ${name}, live`}
            className={`block object-contain transition-transform duration-[60ms] ease-linear ${full ? "absolute inset-0 h-full w-full" : "aspect-video w-full"} ${live ? "" : "invisible"}`}
          />
          {steering && <RemoteSurface video={video} zoom={zoom} onAction={act} className="absolute inset-0 z-[5] cursor-crosshair" />}
          {steering && <PointerView video={video} zoom={zoom} />}
          {steering && hint && (
            <div className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3 ${full ? "top-3" : "top-14 sm:top-16"}`} role="status">
              <div className="glass-strong flex items-center gap-2.5 whitespace-nowrap rounded-full px-3 py-2 text-[11px] text-ink sm:gap-3 sm:px-3.5 sm:text-[12.5px]">
                <span className="flex items-center gap-1.5">
                  <Icon name="tap" className="h-3.5 w-3.5 text-green-300" />
                  {touch ? "Slide to move" : "Point and click"}
                </span>
                <span className="h-3 w-px bg-line-subtle" />
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-green-300 shadow-[0_0_8px_2px_rgba(31,242,92,0.8)]" />
                  {touch ? "Tap to click" : "Wheel to scroll"}
                </span>
              </div>
            </div>
          )}
          {rail && typing && <div className="absolute inset-x-2 top-2 z-20">{typer}</div>}
          {rail && remote.paused && (
            <div className="absolute inset-x-2 bottom-2 z-20">
              <PausedNote remote={remote} />
            </div>
          )}
          {!live && (
            <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_center,rgba(31,242,92,0.07),transparent_65%)] pt-12 pb-4 sm:py-0">
              <Waiting phase={phase} name={name} onRetry={onRetry} />
            </div>
          )}
          {!full && <Corners />}
          {!rail && (
            <div className="absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-2 sm:p-4">
              <div className="glass-strong flex min-w-0 items-center gap-2 rounded-full py-1 pr-3.5 pl-1">
                <span
                  className={`hud flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] ${live ? "bg-green-400/15 text-green-300 shadow-[0_0_0_1px_rgba(77,255,124,0.45)]" : "bg-white/[0.06] text-ink-faint"}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${live ? "animate-pulse bg-green-400 shadow-[0_0_8px_2px_rgba(31,242,92,0.8)]" : "bg-ink-faint"}`} />
                  Live
                </span>
                <span className="truncate text-[12.5px] font-semibold text-ink sm:text-[14px]">{name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {live && !(deck && steering) && <RemoteSwitch remote={remote} />}
                {live && words !== null && <span className="hud glass-strong hidden rounded-full px-2.5 py-1.5 text-[10px] text-ink-muted tabular-nums sm:inline">{words}</span>}
                <button
                  type="button"
                  onClick={toggleFull}
                  className="glass-strong grid h-9 w-9 place-items-center rounded-full text-ink transition-colors duration-200 ease-ui hover:text-green-300 sm:h-10 sm:w-10"
                  aria-label={full ? "Leave full screen" : "Full screen"}
                  title={full ? "Leave full screen" : "Full screen"}
                >
                  <Icon name={full ? "shrink" : "expand"} className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          {live && !remote.on && move !== null && look !== null && (
            <div className={`absolute inset-x-4 bottom-4 z-10 ${full ? "block" : "hidden sm:block"}`} aria-live="polite">
              <Caption move={move} look={look} />
            </div>
          )}
        </div>
        {rail && <div className="flex shrink-0 items-center py-2 pr-2">{pad}</div>}
      </div>
      {steering && !full && touch && <TouchPad video={video} zoom={zoom} onAction={act} className={deck ? "min-h-0 flex-1" : "h-[min(34vh,300px)] min-h-[190px]"} />}
      {steering && !full && (
        <div className={`flex shrink-0 flex-col gap-2.5 ${deck ? "" : "glass rounded-panel p-3"}`}>
          {!deck && <PausedNote remote={remote} />}
          {typing && typer}
          {pad}
        </div>
      )}
      {live && !remote.on && move !== null && look !== null && (
        <div className="sm:hidden" aria-live="polite">
          <Caption move={move} look={look} />
        </div>
      )}
    </div>
  );

  return deck ? createPortal(body, document.body) : body;
}
