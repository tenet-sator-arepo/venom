import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import { mark } from "../ui.ts";
import { Icon, type IconName } from "./Icon.tsx";

const reach = 0.82;

export type DecisionTone = "green" | "amber";

const thumbTone: Record<DecisionTone, string> = {
  green: "glossy",
  amber: "glossy-amber",
};

const fillTone: Record<DecisionTone, string> = {
  green: "from-green-400/5 to-green-400/35",
  amber: "from-amber-300/5 to-amber-300/35",
};

const trackTone: Record<DecisionTone, string> = {
  green: "shadow-[inset_0_2px_10px_rgba(0,0,0,0.55),0_0_0_1.5px_rgba(45,240,106,0.45)] light:shadow-[inset_0_2px_6px_rgba(20,60,35,0.15),0_0_0_1.5px_rgba(34,215,94,0.45)]",
  amber: "shadow-[inset_0_2px_10px_rgba(0,0,0,0.55),0_0_0_1.5px_rgba(255,201,60,0.5)] light:shadow-[inset_0_2px_6px_rgba(90,60,0,0.15),0_0_0_1.5px_rgba(240,170,0,0.55)]",
};

const words: Record<DecisionTone, string> = {
  green:
    "bg-[linear-gradient(90deg,rgba(255,255,255,0.45)_0%,#d9ffe3_45%,#4dff7c_50%,#d9ffe3_55%,rgba(255,255,255,0.45)_100%)] light:bg-[linear-gradient(90deg,#33473b_0%,#0b140f_45%,#13b94a_50%,#0b140f_55%,#33473b_100%)]",
  amber:
    "bg-[linear-gradient(90deg,rgba(255,255,255,0.45)_0%,#fff3d6_45%,#f2c46d_50%,#fff3d6_55%,rgba(255,255,255,0.45)_100%)] light:bg-[linear-gradient(90deg,#4a3a10_0%,#2a1c00_45%,#c98a00_50%,#2a1c00_55%,#4a3a10_100%)]",
};

export interface SlideProps {
  readonly label: string;
  readonly busyLabel: string;
  readonly icon: IconName;
  readonly tone?: DecisionTone;
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly onConfirm: () => void;
}

export function SlideToConfirm({ label, busyLabel, icon, tone = "green", busy, disabled = false, onConfirm }: SlideProps) {
  const track = useRef<HTMLDivElement>(null);
  const grip = useRef<{ readonly start: number; readonly from: number } | null>(null);
  const [shift, setShift] = useState(0);
  const [held, setHeld] = useState(false);
  const [nudge, setNudge] = useState(false);
  const locked = busy || disabled;

  function room(): number {
    const element = track.current;
    return element === null ? 0 : Math.max(0, element.clientWidth - 56);
  }

  function down(event: ReactPointerEvent<HTMLButtonElement>) {
    if (locked) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { start: event.clientX, from: shift };
    setHeld(true);
  }

  function move(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = grip.current;
    if (current === null) {
      return;
    }
    setShift(Math.min(room(), Math.max(0, current.from + event.clientX - current.start)));
  }

  function up() {
    const current = grip.current;
    grip.current = null;
    setHeld(false);
    if (current === null) {
      return;
    }
    const space = room();
    if (space > 0 && shift >= space * reach) {
      setShift(space);
      onConfirm();
      return;
    }
    if (shift < 4) {
      setNudge(true);
      window.setTimeout(() => setNudge(false), 520);
    }
    setShift(0);
  }

  function key(event: KeyboardEvent<HTMLButtonElement>) {
    if (!locked && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      setShift(room());
      onConfirm();
    }
  }

  const resting = busy ? room() : shift;
  const share = room() === 0 ? 0 : resting / room();

  return (
    <div
      ref={track}
      className={`relative isolate h-14 min-w-0 flex-1 overflow-hidden rounded-full bg-[#020604] light:bg-[#eef4f0] ${trackTone[tone]} ${disabled ? "opacity-45" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 rounded-full bg-linear-to-r ${fillTone[tone]} ${held ? "" : "transition-[width] duration-300 ease-ui"}`}
        style={{ width: resting + 56 }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 pl-12 text-[15px] font-bold tracking-wide"
        style={{ opacity: Math.max(0, 1 - share * 1.6) }}
      >
        <span className={`animate-shimmer bg-[length:200%_100%] bg-clip-text text-transparent ${words[tone]}`}>{busy ? busyLabel : label}</span>
        {!busy && (
          <span className="flex text-ink-faint">
            <Icon name="chevron" className="h-3.5 w-3.5 -rotate-90 opacity-40" />
            <Icon name="chevron" className="-ml-2 h-3.5 w-3.5 -rotate-90 opacity-70" />
          </span>
        )}
      </span>
      <button
        type="button"
        aria-label={label}
        disabled={locked}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        className={`absolute top-1 left-1 grid h-12 w-12 touch-none place-items-center rounded-full ${thumbTone[tone]} ${held ? "" : "transition-transform duration-300 ease-ui"} ${nudge ? "animate-nudge" : ""} ${locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"}`}
        style={{ transform: `translateX(${resting}px)` }}
      >
        {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-black/25 border-t-black/80" /> : <Icon name={icon} className="h-5 w-5" />}
      </button>
    </div>
  );
}

export function RefuseButton({
  label,
  icon,
  busy,
  onRefuse,
  ref,
}: {
  readonly label: string;
  readonly icon: IconName;
  readonly busy: boolean;
  readonly onRefuse: () => void;
  readonly ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={busy}
      onClick={onRefuse}
      aria-label={label}
      title={label}
      className="glass grid h-14 w-14 shrink-0 place-items-center rounded-full text-ink transition-[color,transform] duration-200 ease-ui hover:text-red-400 active:scale-95 disabled:opacity-40"
    >
      <Icon name={icon} className="h-5 w-5" />
    </button>
  );
}

export const eyeRing =
  "grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_40%_30%,#123a20,#03100a)] text-green-400 shadow-[0_0_0_2px_rgba(45,240,106,0.85),0_0_16px_-2px_rgba(34,229,95,0.75),inset_0_2px_3px_rgba(255,255,255,0.12)] light:bg-[radial-gradient(circle_at_40%_30%,#ffffff,#e3f8ea)] light:text-green-200 light:shadow-[0_0_0_2px_#86e2a6,0_6px_14px_-6px_rgba(20,140,60,0.55),inset_0_2px_2px_#fff]";

export function EyeButton({ label, onSee }: { readonly label: string; readonly onSee: () => void }) {
  return (
    <button
      type="button"
      onClick={onSee}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
      className={`${eyeRing} transition-[filter,transform] duration-200 ease-ui hover:brightness-125 active:scale-95`}
    >
      <Icon name="eye" className="h-[21px] w-[21px]" />
    </button>
  );
}

export interface DecisionCardProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly tone?: DecisionTone;
  readonly note?: string | null;
  readonly onSee: (() => void) | null;
  readonly aside?: ReactNode;
  readonly details?: ReactNode;
  readonly dialog?: boolean;
  readonly children: ReactNode;
}

const sweep: Record<DecisionTone, string> = {
  green: "bg-[conic-gradient(from_0deg,transparent_0deg,rgba(77,255,124,0.95)_50deg,transparent_110deg,transparent_360deg)]",
  amber: "bg-[conic-gradient(from_0deg,transparent_0deg,rgba(242,196,109,0.95)_50deg,transparent_110deg,transparent_360deg)]",
};

export function DecisionCard({ eyebrow, title, tone = "green", note = null, onSee, aside = null, details = null, dialog = false, children }: DecisionCardProps) {
  return (
    <section aria-label={eyebrow} className={`relative isolate w-full animate-rise overflow-hidden p-px ${dialog ? "max-w-[540px] rounded-t-[28px] shadow-[0_0_80px_-20px_rgba(242,196,109,0.55)] sm:rounded-[28px]" : "max-w-[560px] rounded-[24px] rounded-tl-md shadow-[0_0_50px_-22px_rgba(31,242,92,0.9)]"}`}>
      <span aria-hidden="true" className="absolute inset-0 bg-[#ffffff14] light:bg-[#0b140f14]" />
      <span aria-hidden="true" className={`absolute top-1/2 left-1/2 aspect-square w-[160%] -translate-x-1/2 -translate-y-1/2 animate-sweep ${sweep[tone]}`} />
      <div className={`relative flex flex-col gap-4 bg-[#060c08f7] light:bg-[#fbfefc] ${dialog ? "rounded-t-[27px] p-5 pb-[max(env(safe-area-inset-bottom),20px)] sm:rounded-[27px] sm:p-6" : "rounded-[23px] rounded-tl-[5px] p-4 sm:p-5"}`}>
        <span aria-hidden="true" className={`pointer-events-none absolute -top-16 -right-10 h-40 w-40 rounded-full blur-3xl ${tone === "green" ? "bg-green-500/[0.14]" : "bg-amber-400/[0.12]"}`} />
        <div className="relative flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-2">
            <span className={`${tone === "green" ? mark.tag : mark.caution} self-start`}>
              <span className="relative flex h-2 w-2">
                <span className={`absolute inset-0 animate-ping rounded-full ${tone === "green" ? "bg-green-400/70" : "bg-status-wait/70"}`} />
                <span className={`relative h-2 w-2 rounded-full ${tone === "green" ? "bg-green-400" : "bg-status-wait"}`} />
              </span>
              {eyebrow}
            </span>
            <h3 className={`leading-snug font-bold break-words text-ink ${dialog ? "text-[20px]" : "line-clamp-3 text-[18px]"}`}>{title}</h3>
          </div>
          {onSee !== null && <EyeButton label="See everything" onSee={onSee} />}
          {aside}
        </div>
        {details !== null && <div className="relative flex flex-wrap items-center gap-1.5">{details}</div>}
        <div className="relative flex items-center gap-2.5">{children}</div>
        {note !== null && <p className="relative -mt-1 text-center text-[12px] text-ink-faint">{note}</p>}
      </div>
    </section>
  );
}
