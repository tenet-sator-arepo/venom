import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject, type WheelEvent as ReactWheelEvent } from "react";
import type { ScreenKey } from "@venom/contracts";
import { followView, glide, pad, pictureBox, remoteKeys, spotIn, typedDiff, typedMark, type RemoteAction, type RemoteControl, type RemoteSpot } from "../remote.ts";
import type { Pointing } from "../../../shared/bridge.ts";
import { onPointer } from "../rtc-peer.ts";
import { mark as marks } from "../ui.ts";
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
      className={`flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[14px] font-bold transition-[filter,color] duration-200 ease-ui ${
        remote.on ? "glossy hover:brightness-110" : "glass-strong text-ink hover:text-green-300"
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
  zoom,
  onAction,
  className,
  children,
}: {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly zoom: number;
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

  function slide(dx: number, dy: number, ms: number): RemoteAction {
    return { kind: "move", ...glide(dx / zoom, dy / zoom, ms / zoom, ratio()) };
  }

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
    event.preventDefault();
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
      onAction(slide(event.clientX - finger.startX, event.clientY - finger.startY, event.timeStamp - current.began));
      return;
    }
    if (dx !== 0 || dy !== 0) {
      onAction(slide(dx, dy, ms));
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

export function TouchPad({
  video,
  zoom,
  onAction,
  className,
}: {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly zoom: number;
  readonly onAction: (action: RemoteAction) => void;
  readonly className: string;
}) {
  return (
    <RemoteSurface
      video={video}
      zoom={zoom}
      onAction={onAction}
      className={`glass relative isolate overflow-hidden rounded-panel ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_110%,rgba(34,229,95,0.16),transparent_62%)] light:bg-[radial-gradient(ellipse_at_50%_110%,rgba(34,229,95,0.12),transparent_62%)]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(rgba(77,255,124,0.25)_1px,transparent_1.2px)] [background-size:20px_20px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_78%)]"
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
        <span className="tile-green mb-1.5 grid h-14 w-14 place-items-center rounded-[16px]">
          <Icon name="tap" className="h-7 w-7" />
        </span>
        <span className="text-[19px] font-bold text-ink">Touchpad</span>
        <span className="flex flex-col gap-1 text-[14px] leading-snug text-ink-muted">
          <span>Slide to move</span>
          <span>Tap to click</span>
          <span>Two fingers: right click, scroll</span>
        </span>
      </div>
    </RemoteSurface>
  );
}

export function PointerView({ video, zoom }: { readonly video: RefObject<HTMLVideoElement | null>; readonly zoom: number }) {
  const mark = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const last = useRef<Pointing | null>(null);
  const scale = useRef(zoom);

  function place(element: HTMLVideoElement, spot: RemoteSpot, view: { readonly x: number; readonly y: number }, size: number): string {
    const box = pictureBox({ left: 0, top: 0, width: element.offsetWidth, height: element.offsetHeight }, element.videoWidth, element.videoHeight);
    const left = element.offsetLeft + view.x + (box.left + spot.x * box.width) * size;
    const top = element.offsetTop + view.y + (box.top + spot.y * box.height) * size;
    return `translate(${left}px, ${top}px)`;
  }

  function paint() {
    const element = video.current;
    const arrow = mark.current;
    const line = bar.current;
    if (element === null || arrow === null || line === null) {
      return;
    }
    const pointing = last.current;
    const focus = pointing === null ? null : (pointing.caret ?? pointing);
    const size = focus === null ? 1 : scale.current;
    const view = focus === null ? { x: 0, y: 0 } : followView(focus, size, element.offsetWidth, element.offsetHeight, element.videoWidth, element.videoHeight);
    element.style.transformOrigin = "0 0";
    element.style.transform = size > 1 ? `translate(${view.x}px, ${view.y}px) scale(${size})` : "";
    arrow.style.opacity = pointing === null ? "0" : "1";
    line.style.opacity = pointing === null || pointing.caret === null ? "0" : "1";
    if (pointing === null) {
      return;
    }
    arrow.style.transform = place(element, pointing, view, size);
    if (pointing.caret !== null) {
      line.style.transform = place(element, pointing.caret, view, size);
      line.style.height = `${Math.max(14, Math.min(40, 18 * size))}px`;
    }
  }

  useEffect(
    () =>
      onPointer((pointing) => {
        last.current = pointing;
        paint();
      }),
    [],
  );

  useEffect(() => {
    scale.current = zoom;
    paint();
  }, [zoom]);

  useEffect(() => {
    const element = video.current;
    return () => {
      if (element !== null) {
        element.style.transform = "";
      }
    };
  }, [video]);

  return (
    <>
      <span ref={bar} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-20 opacity-0 transition-[opacity,transform] duration-[60ms] ease-linear" style={{ willChange: "transform" }}>
        <span className="absolute bottom-0 -left-px block h-full w-[3px] animate-pulse rounded-full bg-green-300 shadow-[0_0_10px_2px_rgba(31,242,92,0.95)]" />
      </span>
      <span ref={mark} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-20 opacity-0 transition-[opacity,transform] duration-[60ms] ease-linear" style={{ willChange: "transform" }}>
        <span className="absolute -top-4 -left-4 h-8 w-8 animate-breathe rounded-full bg-green-400/20 blur-[2px]" />
        <svg viewBox="0 0 24 24" className="absolute -top-px -left-px h-6 w-6 drop-shadow-[0_0_6px_rgba(31,242,92,0.95)]">
          <path d="M2 1.5 L2 19 L6.6 14.6 L9.6 21.6 L13 20.1 L10 13.3 L16.4 13.3 Z" fill="#050806" stroke="#4dff7c" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      </span>
    </>
  );
}

export function PausedNote({ remote }: { readonly remote: RemoteControl }) {
  if (!remote.paused) {
    return null;
  }
  return (
    <div className="flex items-center gap-2" role="status">
      <span className={`${marks.caution} min-w-0 py-1.5`}>
        <Icon name="pause" className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">VENOM paused for you</span>
      </span>
      <button type="button" onClick={remote.resume} className="glossy ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold transition-[filter] duration-200 ease-ui hover:brightness-110">
        <Icon name="play" className="h-3 w-3" />
        Carry on
      </button>
    </div>
  );
}

function Echo({ said }: { readonly said: string }) {
  const shown = [...said].slice(-60);
  return (
    <div className="flex min-h-7 min-w-0 flex-1 items-center overflow-hidden font-mono text-[13px] whitespace-pre text-ink" aria-live="polite">
      <span className="flex min-w-0 items-center justify-end overflow-hidden">
        {shown.length === 0 && <span className="font-sans text-[12px] text-ink-faint">Letters go straight to the computer</span>}
        {shown.map((letter, index) =>
          letter === " " ? (
            <span key={index} className="mx-px inline-grid h-4 w-2.5 place-items-center">
              <span className="h-1 w-1 rounded-full bg-green-300/80" />
            </span>
          ) : (
            <span key={index}>{letter}</span>
          ),
        )}
      </span>
      <span className="ml-px h-4 w-0.5 shrink-0 animate-pulse bg-green-300 shadow-[0_0_6px_rgba(31,242,92,0.9)]" />
    </div>
  );
}

export function LiveTyping({
  field,
  remote,
  name,
  said,
  onSaid,
}: {
  readonly field: RefObject<HTMLInputElement | null>;
  readonly remote: RemoteControl;
  readonly name: string;
  readonly said: string;
  readonly onSaid: (said: string) => void;
}) {
  const [value, setValue] = useState(typedMark);

  useEffect(() => {
    field.current?.focus();
  }, [field]);

  function change(next: string) {
    const { erase, add } = typedDiff(value, next);
    for (let count = 0; count < erase; count += 1) {
      remote.send({ kind: "key", key: "backspace" });
    }
    if (add.length > 0) {
      remote.send({ kind: "type", text: add });
    }
    onSaid([...said].slice(0, Math.max(0, [...said].length - erase)).join("").concat(add).slice(-200));
    setValue(next.startsWith(typedMark) ? next : typedMark + next);
  }

  return (
    <label className="well flex min-w-0 items-center gap-2 rounded-2xl py-1 pr-1 pl-3.5 focus-within:border-green-400/70 focus-within:shadow-glow">
      <Icon name="keyboard" className="h-4 w-4 shrink-0 text-green-300" />
      <Echo said={said} />
      <input
        ref={field}
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            remote.send({ kind: "key", key: "enter" });
            onSaid("");
            setValue(typedMark);
          }
        }}
        enterKeyHint="enter"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label={`Type on ${name}`}
        className="h-8 w-8 shrink-0 cursor-text rounded-lg border-0 bg-transparent text-transparent caret-transparent outline-none"
      />
    </label>
  );
}

function hold(event: ReactPointerEvent<HTMLButtonElement>) {
  if (event.pointerType !== "mouse") {
    event.preventDefault();
  }
}

const keyLook =
  "glass grid h-11 min-w-0 place-items-center rounded-2xl px-1 text-[12.5px] font-semibold sm:text-[13px] text-ink transition-[color,transform] duration-200 ease-ui hover:text-green-300 active:scale-95";

function Toggle({ on, label, icon, onClick }: { readonly on: boolean; readonly label: string; readonly icon: "keyboard" | "search"; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      onPointerDown={hold}
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={`grid h-11 min-w-0 place-items-center rounded-2xl transition-[color,transform] duration-200 ease-ui active:scale-95 ${on ? "pill-on" : "glass text-ink hover:text-green-300"}`}
    >
      <Icon name={icon} className="h-[18px] w-[18px]" />
    </button>
  );
}

export function KeyPad({
  remote,
  typing,
  zoomed,
  rail,
  onTyping,
  onZoom,
  onKey,
  onLeave,
}: {
  readonly remote: RemoteControl;
  readonly typing: boolean;
  readonly zoomed: boolean;
  readonly rail: boolean;
  readonly onTyping: () => void;
  readonly onZoom: () => void;
  readonly onKey: (key: ScreenKey) => void;
  readonly onLeave: (() => void) | null;
}) {
  return (
    <div className={rail ? "grid w-[118px] grid-cols-2 content-center gap-1.5" : "grid grid-cols-[repeat(6,minmax(0,1fr))_auto] gap-1.5"}>
      <Toggle on={typing} label="Keyboard" icon="keyboard" onClick={onTyping} />
      <Toggle on={zoomed} label={zoomed ? "See the whole screen" : "Come close to the pointer"} icon="search" onClick={onZoom} />
      {remoteKeys.map((item) => (
        <button key={item.key} type="button" onPointerDown={hold} onClick={() => onKey(item.key)} className={keyLook}>
          {item.label}
        </button>
      ))}
      {onLeave !== null && (
        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave full screen"
          className="glass col-span-2 flex h-11 items-center justify-center gap-1.5 rounded-2xl text-[13px] font-semibold text-ink transition-colors duration-200 ease-ui hover:text-green-300"
        >
          <Icon name="shrink" className="h-4 w-4" />
          Leave
        </button>
      )}
      <button
        type="button"
        onClick={remote.toggle}
        aria-label="Done, hand the computer back"
        className={`glossy flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl px-3 text-[14px] sm:px-4 font-bold transition-[filter] duration-200 ease-ui hover:brightness-110 ${rail ? "col-span-2" : ""}`}
      >
        <Icon name="check" className="h-4 w-4" />
        Hand it back
      </button>
    </div>
  );
}
