import type { Task, TaskMove } from "@venom/contracts";
import { useEffect, useState } from "react";
import type { Vision } from "../../../shared/bridge.ts";
import { actOf, workedFor, type Act } from "../act-words.ts";
import { jobTitle } from "../chat-folds.ts";
import { moveIcon } from "../move-words.ts";
import { Icon, type IconName } from "./Icon.tsx";

const rays = Array.from({ length: 60 }, (_, index) => index);
const waiting = ["w-4/5", "w-3/5", "w-11/12", "w-2/3", "w-3/4"];
const lineHeight = 30;

function actIcon(state: Act["state"], move: TaskMove | null): IconName {
  if (state !== "moving" || move === null) {
    return state === "looking" ? "eye" : "sparkle";
  }
  return move.move.name === "read" && /^https?:/iu.test(move.move.file) ? "globe" : moveIcon(move);
}

function Iris() {
  return (
    <svg viewBox="0 0 120 120" className="absolute top-1/2 -left-[26px] h-[132px] w-[132px] -translate-y-1/2 overflow-visible" aria-hidden="true">
      <defs>
        <radialGradient id="lens-iris">
          <stop offset="0" stopColor="#eafff0" />
          <stop offset="0.16" stopColor="#6dffa0" />
          <stop offset="0.42" stopColor="#12a648" />
          <stop offset="0.78" stopColor="#053318" />
          <stop offset="1" stopColor="#010a05" />
        </radialGradient>
        <filter id="lens-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <circle cx="60" cy="60" r="40" fill="#3dff7a" opacity="0.45" filter="url(#lens-glow)" />
      <circle cx="60" cy="60" r="38" fill="url(#lens-iris)" />
      {rays.map((ray) => (
        <line key={ray} x1="60" y1="43" x2="60" y2={ray % 3 === 0 ? 24 : 29} stroke="#c9ffd9" strokeWidth={ray % 3 === 0 ? 1 : 0.6} opacity={ray % 2 === 0 ? 0.55 : 0.28} transform={`rotate(${ray * 6} 60 60)`} />
      ))}
      <g className="lens-glance">
        <circle cx="60" cy="60" r="15.5" fill="#010503" stroke="#b8ffcf" strokeOpacity="0.8" />
        <ellipse cx="53" cy="52" rx="5.5" ry="3.6" fill="#ffffff" opacity="0.9" transform="rotate(-35 53 52)" />
      </g>
      <circle cx="60" cy="60" r="45" fill="none" stroke="#3dff7a" strokeWidth="1.6" strokeDasharray="70 24 18 60" opacity="0.9" className="lens-turn" />
      <circle cx="60" cy="60" r="50" fill="none" stroke="#3dff7a" strokeWidth="0.8" strokeDasharray="2 5" opacity="0.6" className="lens-turn-back" />
    </svg>
  );
}

function PageSight({ lines }: { readonly lines: readonly string[] }) {
  if (lines.length === 0) {
    return (
      <div className="absolute inset-0 flex flex-col justify-center gap-4 pr-6 pl-[66px]">
        {waiting.map((width) => (
          <span key={width} className={`lens-wait h-2 rounded-full ${width}`} />
        ))}
      </div>
    );
  }
  return (
    <div className="absolute inset-0 overflow-hidden">
      <span className="lens-band absolute top-1/2 right-3.5 left-[58px] h-[32px] -translate-y-1/2 rounded-[10px]" />
      <ol className="lens-lines absolute top-[calc(50%-15px)] right-5 left-[68px] m-0 list-none p-0" style={{ animationDuration: `${lines.length * 0.55}s`, ["--lens-far" as string]: `-${(lines.length - 1) * lineHeight}px` }}>
        {lines.map((line, index) => (
          <li key={index} className="truncate text-[13.5px] font-medium" style={{ height: lineHeight, lineHeight: `${lineHeight}px` }}>
            {line}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ScreenSight({ picture, width, height, aim }: Extract<Vision, { kind: "screen" }>) {
  return (
    <div className="absolute inset-y-2 right-3 left-[44px] grid place-items-center">
      <div className="lens-screen relative max-h-full max-w-full overflow-hidden rounded-[11px]" style={{ aspectRatio: `${width} / ${height}`, width: "100%" }}>
        <img src={`data:image/jpeg;base64,${picture}`} alt="What VENOM sees on the screen" draggable={false} className="h-full w-full object-cover" />
        {aim !== null && (
          <span
            className="lens-aim absolute"
            style={{ left: `${((aim.x + aim.width / 2) / width) * 100}%`, top: `${((aim.y + aim.height / 2) / height) * 100}%`, width: `max(26px, ${(aim.width / width) * 100 + 5}%)`, height: `max(20px, ${(aim.height / height) * 100 + 7}%)` }}
          />
        )}
      </div>
    </div>
  );
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function Lens({ task, move, vision }: { readonly task: Task; readonly move: TaskMove | null; readonly vision: Vision | null }) {
  const now = useNow();
  const act = actOf(move, vision);
  return (
    <div className="relative -mx-1 flex flex-col gap-3">
      <div className="lens relative h-[158px] overflow-hidden rounded-[28px]">
        <div className="lens-sight absolute inset-y-0 right-0 left-[78px]">
          {vision?.kind === "screen" && !act.reading ? <ScreenSight key="screen" {...vision} /> : <PageSight key={vision?.kind === "page" ? vision.place : "none"} lines={vision?.kind === "page" ? vision.lines : []} />}
        </div>
        <span className="lens-beam absolute inset-y-0 left-[52px] w-[150px]" />
        <Iris />
        <span className="lens-rim pointer-events-none absolute inset-0 rounded-[28px]" />
      </div>
      <div className="flex items-center gap-2.5 px-1.5">
        <span className="lens-act grid h-8 w-8 shrink-0 place-items-center rounded-full">
          <Icon name={actIcon(act.state, move)} className="h-4 w-4" />
        </span>
        <span aria-live="polite" className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
          {act.verb}
          {act.what !== null && <span className="font-bold text-green-300 light:text-[#0b7a31]">{` ${act.what}`}</span>}
        </span>
        <span className="text-[13px] text-ink-muted tabular-nums">{workedFor(task.created_at, now)}</span>
      </div>
    </div>
  );
}

export function HeldJob({ task }: { readonly task: Task }) {
  return (
    <div className="held-job relative flex items-center gap-3 rounded-full py-2 pr-4 pl-2">
      <svg viewBox="0 0 44 44" className="h-11 w-11 shrink-0 overflow-visible" aria-hidden="true">
        <circle cx="22" cy="22" r="9" fill="var(--held-sun)" opacity="0.28" />
        <circle cx="22" cy="22" r="5.5" fill="var(--held-sun)" />
        <g transform="rotate(-24 22 22)">
          <ellipse cx="22" cy="22" rx="20" ry="7.5" fill="none" stroke="var(--held-sun)" strokeWidth="1.8" strokeDasharray="62 12 12 10" />
          <circle r="2.8" fill="var(--held-moon)">
            <animateMotion dur="5s" repeatCount="indefinite" path="M2 22a20 7.5 0 1 1 40 0a20 7.5 0 1 1 -40 0" />
          </circle>
        </g>
      </svg>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[14.5px] font-semibold text-ink">{jobTitle(task, task.request_text)}</span>
        <span className="held-words text-[12.5px] font-medium">On hold. I go back to it right after.</span>
      </span>
    </div>
  );
}
