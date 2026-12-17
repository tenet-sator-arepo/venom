import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { keptHead } from "../head/kept-head.ts";
import type { HeadMode } from "../head/skull.ts";
import type { HeadChoice, HeadLook } from "../head-view.ts";
import { Emblem } from "./Emblem.tsx";
import { Icon } from "./Icon.tsx";

const solid = "bg-linear-to-b from-[rgba(16,28,20,0.97)] to-[rgba(3,7,5,0.98)] shadow-[0_0_0_1px_rgba(77,255,138,0.35),0_14px_30px_-14px_rgba(0,0,0,0.9)] light:from-[#ffffff] light:to-[#f6faf7] light:shadow-[0_0_0_1px_#cfe6d7,0_14px_28px_-16px_rgba(20,60,35,0.5)]";

export interface HeadProps {
  readonly look: HeadLook;
  readonly stop: ReactNode;
  readonly onChoose: (choice: HeadChoice) => void;
  readonly onHide: () => void;
  readonly onThrough: (through: boolean) => void;
}

export function Face({ mode, className = "h-[222px] w-[296px]" }: { readonly mode: HeadMode; readonly className?: string }) {
  const place = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(true);
  useLayoutEffect(() => {
    const head = keptHead();
    setDrawn(head !== null);
    if (place.current === null || head === null) {
      return;
    }
    const { canvas, scene } = head;
    place.current.prepend(canvas);
    scene.wake();
    const look = (event: MouseEvent) => {
      const box = canvas.getBoundingClientRect();
      scene.look((event.clientX - box.x - box.width / 2) / box.width, (event.clientY - box.y - box.height / 2) / box.height);
    };
    window.addEventListener("mousemove", look);
    return () => {
      window.removeEventListener("mousemove", look);
      scene.rest();
      canvas.remove();
    };
  }, []);
  useLayoutEffect(() => {
    const head = keptHead();
    if (head !== null) {
      head.scene.mode = mode;
    }
  }, [mode]);
  return (
    <div ref={place} className={`relative grid place-items-center ${className}`}>
      {!drawn && <Emblem size={96} />}
    </div>
  );
}

export function Head({ look, stop, onChoose, onHide, onThrough }: HeadProps) {
  const [picked, setPicked] = useState(false);

  useEffect(() => setPicked(false), [look.words]);

  useEffect(() => {
    const follow = (event: MouseEvent) => onThrough(!(event.target instanceof Element && event.target.closest("[data-solid]") !== null));
    const leave = () => onThrough(true);
    onThrough(true);
    window.addEventListener("mousemove", follow);
    document.documentElement.addEventListener("mouseleave", leave);
    return () => {
      window.removeEventListener("mousemove", follow);
      document.documentElement.removeEventListener("mouseleave", leave);
      onThrough(false);
    };
  }, [onThrough]);

  return (
    <div className="flex w-[380px] flex-col items-center">
      <Face mode={look.mode} />
      <div data-solid className={`-mt-1 flex max-w-full items-center gap-1 rounded-[22px] py-1 pr-1 pl-4 ${solid}`}>
        <p aria-live="polite" className="max-h-[180px] overflow-y-auto py-1 text-center text-[16px] leading-snug font-semibold text-balance whitespace-pre-line text-ink">
          {look.words}
        </p>
        {stop}
        <button type="button" onClick={onHide} aria-label="Hide" title="Hide (I stay near the clock)" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:text-red-400">
          <Icon name="cross" className="h-3.5 w-3.5" />
        </button>
      </div>
      {look.choices.length > 0 && (
        <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2">
          {look.choices.map((choice) => (
            <button
              key={choice.words}
              data-solid
              type="button"
              disabled={picked}
              onClick={() => {
                setPicked(true);
                onChoose(choice);
              }}
              className={`min-h-10 max-w-full truncate rounded-full px-4 text-[15px] font-semibold transition-transform active:scale-95 disabled:opacity-50 ${choice.kind === "approve" || choice.kind === "allow" ? "glossy" : `text-ink ${solid}`}`}
            >
              {choice.words}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
