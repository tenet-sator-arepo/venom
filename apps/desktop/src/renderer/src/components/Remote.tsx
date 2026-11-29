import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, type WheelEvent as ReactWheelEvent } from "react";
import { glide, pad, pictureBox, remoteKeys, spotIn, type RemoteAction, type RemoteControl, type RemoteSpot } from "../remote.ts";
import { onPointer } from "../rtc-peer.ts";
import { Icon } from "./Icon.tsx";

type RingKind = "click" | "right";

interface Ring {
  readonly id: number;
  readonly left: number;
  readonly top: number;
  readonly kind: RingKind;
}

interface Finger {
  readonly startX: number;
  readonly startY: number;
  x: number;
  y: number;
  at: number;
}

interface Stroke {
  mode: "one" | "two";
  readonly began: number;
  moved: boolean;
  scroll: number;
}

const ringTone: Record<RingKind, string> = {
  click: "border-green-300 shadow-[0_0_18px_4px_rgba(31,242,92,0.55)]",
  right: "border-status-wait shadow-[0_0_18px_4px_rgba(242,196,109,0.55)]",
};

export function RemoteSwitch({ remote }: { readonly remote: RemoteControl }) {
  if (!remote.ready) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={remote.toggle}
      aria-pressed={remote.on}
      title={remote.on ? "Hand the computer back" : "Take control"}
      className={`flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold transition-[background-color,box-shadow,color] duration-200 ease-ui ${
        remote.on
          ? "bg-linear-to-b from-green-400 to-green-600 text-on-accent shadow-[0_0_0_1px_rgba(77,255,124,0.7),0_0_22px_-2px_rgba(31,242,92,0.85)]"
          : "glass-strong text-ink hover:border-green-400/50 hover:text-green-300"
      }`}
    >
      <Icon name="tap" className="h-4 w-4" />
      Remote
    </button>
  );
}

function middleOf(fingers: ReadonlyMap<number, Finger>): { readonly x: number; readonly y: number } {
  const all = [...fingers.values()];
  return { x: all.reduce((sum, finger) => sum + finger.x, 0) / Math.max(1, all.length), y: all.reduce((sum, finger) => sum + finger.y, 0) / Math.max(1, all.length) };
}

export function RemoteSurface({
  video,
  onAction,
  className,
  children,
}: {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly onAction: (action: RemoteAction) => void;
  readonly className: string;
  readonly children?: ReactNode;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, Finger>());
  const stroke = useRef<Stroke | null>(null);
  const middle = useRef({ x: 0, y: 0 });
  const counter = useRef(0);
  const [rings, setRings] = useState<readonly Ring[]>([]);

  function ratio(): number {
    const element = video.current;
    return element === null || element.videoHeight === 0 ? 16 / 9 : element.videoWidth / element.videoHeight;
  }

  function spotAt(clientX: number, clientY: number): RemoteSpot | null {
    const element = video.current;
    if (element === null) {
      return null;
    }
    const rect = element.getBoundingClientRect();
    return spotIn(pictureBox({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }, element.videoWidth, element.videoHeight), clientX, clientY);
  }

  function ring(clientX: number, clientY: number, kind: RingKind) {
    const box = surface.current?.getBoundingClientRect();
    if (box === undefined) {
      return;
    }
    counter.current += 1;
    const next: Ring = { id: counter.current, left: clientX - box.left, top: clientY - box.top, kind };
    setRings((current) => [...current.slice(-5), next]);
    window.setTimeout(() => setRings((current) => current.filter((item) => item.id !== next.id)), 950);
  }

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse") {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, at: event.timeStamp });
    if (fingers.current.size === 1) {
      stroke.current = { mode: "one", began: event.timeStamp, moved: false, scroll: 0 };
      return;
    }
    if (stroke.current !== null && fingers.current.size === 2) {
      stroke.current.mode = "two";
      stroke.current.moved = stroke.current.moved || event.timeStamp - stroke.current.began > pad.tapMs;
      stroke.current.scroll = 0;
      middle.current = middleOf(fingers.current);
    }
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const finger = fingers.current.get(event.pointerId);
    const current = stroke.current;
    if (finger === undefined || current === null) {
      return;
    }
    const dx = event.clientX - finger.x;
    const dy = event.clientY - finger.y;
    const ms = event.timeStamp - finger.at;
    finger.x = event.clientX;
    finger.y = event.clientY;
    finger.at = event.timeStamp;
    if (current.mode === "two") {
      const next = middleOf(fingers.current);
      const shift = next.y - middle.current.y;
      middle.current = next;
      if (!current.moved && Math.hypot(event.clientX - finger.startX, event.clientY - finger.startY) > pad.slop) {
        current.moved = true;
      }
      if (!current.moved) {
        return;
      }
      current.scroll += shift;
      const steps = Math.trunc(current.scroll / pad.scrollPx);
      if (steps !== 0) {
        current.scroll -= steps * pad.scrollPx;
        onAction({ kind: "scroll", direction: steps < 0 ? "down" : "up", steps: Math.min(10, Math.abs(steps)) });
      }
      return;
    }
    if (!current.moved) {
      if (Math.hypot(event.clientX - finger.startX, event.clientY - finger.startY) <= pad.slop) {
        return;
      }
      current.moved = true;
      onAction({ kind: "move", ...glide(event.clientX - finger.startX, event.clientY - finger.startY, event.timeStamp - current.began, ratio()) });
      return;
    }
    if (dx !== 0 || dy !== 0) {
      onAction({ kind: "move", ...glide(dx, dy, ms, ratio()) });
    }
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    const finger = fingers.current.get(event.pointerId);
    fingers.current.delete(event.pointerId);
    const current = stroke.current;
    if (finger === undefined || current === null) {
      return;
    }
    if (fingers.current.size > 0) {
      middle.current = middleOf(fingers.current);
      return;
    }
    stroke.current = null;
    const quick = event.timeStamp - current.began;
    if (current.mode === "one" && !current.moved && quick <= pad.tapMs) {
      ring(finger.x, finger.y, "click");
      onAction({ kind: "click" });
    }
    if (current.mode === "two" && !current.moved && quick <= pad.pairMs) {
      ring(finger.x, finger.y, "right");
      onAction({ kind: "right" });
    }
  }

  function cancel(event: ReactPointerEvent<HTMLDivElement>) {
    fingers.current.delete(event.pointerId);
    if (fingers.current.size === 0) {
      stroke.current = null;
    }
  }

  function press(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) {
      return;
    }
    const spot = spotAt(event.clientX, event.clientY);
    if (spot !== null) {
      ring(event.clientX, event.clientY, "click");
      onAction({ kind: "click", spot });
    }
  }

  function wheel(event: ReactWheelEvent<HTMLDivElement>) {
    const spot = spotAt(event.clientX, event.clientY);
    if (event.deltaY !== 0 && spot !== null) {
      onAction({ kind: "scroll", spot, direction: event.deltaY > 0 ? "down" : "up", steps: Math.min(3, Math.max(1, Math.round(Math.abs(event.deltaY) / 100))) });
    }
  }

  return (
    <div
      ref={surface}
      role="application"
      aria-label="Touchpad for the computer"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(event) => {
        up(event);
        press(event);
      }}
      onPointerCancel={cancel}
      onWheel={wheel}
      onContextMenu={(event) => {
        event.preventDefault();
        if (fingers.current.size > 0) {
          return;
        }
        const spot = spotAt(event.clientX, event.clientY);
        if (spot !== null) {
          ring(event.clientX, event.clientY, "right");
          onAction({ kind: "right", spot });
        }
      }}
      className={`touch-none select-none ${className}`}
    >
      {children}
      {rings.map((item) => (
        <span key={item.id} aria-hidden="true" className="pointer-events-none absolute" style={{ left: item.left, top: item.top }}>
          <span className={`absolute -top-6 -left-6 h-12 w-12 animate-tap rounded-full border-[2.5px] ${ringTone[item.kind]}`} />
          <span className={`absolute -top-3 -left-3 h-6 w-6 animate-tap rounded-full border-2 [animation-delay:120ms] ${ringTone[item.kind]}`} />
        </span>
      ))}
    </div>
  );
}

export function TouchPad({ video, onAction }: { readonly video: RefObject<HTMLVideoElement | null>; readonly onAction: (action: RemoteAction) => void }) {
  return (
    <RemoteSurface
      video={video}
      onAction={onAction}
      className="glass-strong relative isolate h-[min(34vh,300px)] min-h-[190px] overflow-hidden rounded-overlay border border-green-400/20 bg-[radial-gradient(ellipse_at_50%_115%,rgba(31,242,92,0.13),transparent_62%)]"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgba(77,255,124,0.22)_1px,transparent_1.2px)] [background-size:18px_18px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]"
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-3 rounded-[18px] border border-dashed border-green-400/15" />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-4 px-6">
        <span className="hud text-[10px] tracking-[0.28em] text-green-300/70">Touchpad</span>
        <div className="flex items-start justify-center gap-5 text-center">
          <span className="flex w-16 flex-col items-center gap-1.5">
            <span className="grid h-9 w-9 place-items-center rounded-full border border-green-400/25 bg-green-400/[0.06]">
              <Icon name="tap" className="h-4 w-4 text-green-300" />
            </span>
            <span className="text-[10.5px] leading-tight text-ink-muted">Slide to move</span>
          </span>
          <span className="flex w-16 flex-col items-center gap-1.5">
            <span className="grid h-9 w-9 place-items-center rounded-full border border-green-400/25 bg-green-400/[0.06]">
              <span className="h-2.5 w-2.5 rounded-full bg-green-300 shadow-[0_0_10px_2px_rgba(31,242,92,0.8)]" />
            </span>
            <span className="text-[10.5px] leading-tight text-ink-muted">Tap to click</span>
          </span>
          <span className="flex w-16 flex-col items-center gap-1.5">
            <span className="grid h-9 w-9 place-items-center gap-0.5 rounded-full border border-status-wait/30 bg-status-wait/[0.06]">
              <span className="flex gap-1">
                <span className="h-2 w-2 rounded-full bg-status-wait/90" />
                <span className="h-2 w-2 rounded-full bg-status-wait/90" />
              </span>
            </span>
            <span className="text-[10.5px] leading-tight text-ink-muted">Two fingers: right click, scroll</span>
          </span>
        </div>
      </div>
    </RemoteSurface>
  );
}

export function PointerMark({ video, stage }: { readonly video: RefObject<HTMLVideoElement | null>; readonly stage: RefObject<HTMLDivElement | null> }) {
  const mark = useRef<HTMLSpanElement>(null);

  useEffect(
    () =>
      onPointer((spot) => {
        const element = video.current;
        const holder = stage.current;
        const arrow = mark.current;
        if (arrow === null) {
          return;
        }
        if (spot === null || element === null || holder === null) {
          arrow.style.opacity = "0";
          return;
        }
        const rect = element.getBoundingClientRect();
        const frame = holder.getBoundingClientRect();
        const box = pictureBox({ left: rect.left - frame.left, top: rect.top - frame.top, width: rect.width, height: rect.height }, element.videoWidth, element.videoHeight);
        arrow.style.opacity = "1";
        arrow.style.transform = `translate(${box.left + spot.x * box.width}px, ${box.top + spot.y * box.height}px)`;
      }),
    [video, stage],
  );

  return (
    <span ref={mark} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-20 opacity-0 transition-opacity duration-150" style={{ willChange: "transform" }}>
      <span className="absolute -top-4 -left-4 h-8 w-8 animate-breathe rounded-full bg-green-400/20 blur-[2px]" />
      <svg viewBox="0 0 24 24" className="absolute -top-px -left-px h-6 w-6 drop-shadow-[0_0_6px_rgba(31,242,92,0.95)]">
        <path d="M2 1.5 L2 19 L6.6 14.6 L9.6 21.6 L13 20.1 L10 13.3 L16.4 13.3 Z" fill="#050806" stroke="#4dff7c" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function RemoteDock({ remote, name, floating }: { readonly remote: RemoteControl; readonly name: string; readonly floating: boolean }) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typing) {
      field.current?.focus();
    }
  }, [typing]);

  if (!remote.on) {
    return null;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.length === 0) {
      return;
    }
    remote.send({ kind: "type", text: draft });
    setDraft("");
  }

  const key =
    "grid h-10 min-w-0 place-items-center rounded-xl border border-line bg-white/[0.04] px-1 text-[12.5px] font-semibold text-ink transition-colors duration-200 ease-ui hover:border-green-400/50 hover:text-green-300 active:bg-green-400/20 sm:min-w-11 sm:px-3";

  return (
    <div className={`flex flex-col gap-2 p-2 sm:p-2.5 ${floating ? "glass-strong rounded-[22px] bg-black/55 shadow-[0_10px_40px_-8px_rgba(0,0,0,0.9)] backdrop-blur-md" : "glass-strong rounded-overlay"}`}>
      {remote.paused && (
        <div className="flex items-center gap-2 rounded-xl border border-status-wait/35 bg-status-wait/[0.07] py-1.5 pr-1.5 pl-3">
          <Icon name="pause" className="h-3.5 w-3.5 shrink-0 text-status-wait" />
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">VENOM paused for you</span>
          <button type="button" onClick={remote.resume} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-green-400/15 px-2.5 py-1.5 text-[12px] font-semibold text-green-300 transition-colors duration-200 ease-ui hover:bg-green-400/25">
            <Icon name="play" className="h-3 w-3" />
            Carry on
          </button>
        </div>
      )}
      {typing && (
        <form onSubmit={submit} className="flex items-center gap-2">
          <input
            ref={field}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            enterKeyHint="send"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={`Type on ${name}`}
            className="h-10 min-w-0 flex-1 rounded-xl border border-green-400/30 bg-black/50 px-3 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-green-400/70"
          />
          <button type="submit" aria-label="Send the typing" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-linear-to-b from-green-400 to-green-600 text-on-accent shadow-accent">
            <Icon name="send" className="h-4 w-4" />
          </button>
        </form>
      )}
      <div className="grid grid-cols-[repeat(5,minmax(0,1fr))_auto] gap-1.5 sm:flex sm:items-center">
        <button
          type="button"
          onClick={() => setTyping((open) => !open)}
          aria-pressed={typing}
          aria-label="Keyboard"
          className={`grid h-10 shrink-0 place-items-center rounded-xl border transition-colors duration-200 ease-ui sm:w-11 ${typing ? "border-green-400/60 bg-green-400/15 text-green-300" : "border-line bg-white/[0.04] text-ink hover:text-green-300"}`}
        >
          <Icon name="keyboard" className="h-[18px] w-[18px]" />
        </button>
        {remoteKeys.map((item) => (
          <button key={item.key} type="button" onClick={() => remote.send({ kind: "key", key: item.key })} className={key}>
            {item.label}
          </button>
        ))}
        <span className="hidden flex-1 sm:block" />
        <button
          type="button"
          onClick={remote.toggle}
          aria-label="Done, hand the computer back"
          className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-green-400/40 bg-green-400/[0.08] px-3 text-[12.5px] font-semibold text-green-300 transition-colors duration-200 ease-ui hover:bg-green-400/15"
        >
          <Icon name="check" className="h-4 w-4" />
          Done
        </button>
      </div>
    </div>
  );
}
