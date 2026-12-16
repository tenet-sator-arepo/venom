import { useEffect, useRef, useState, type ReactNode } from "react";
import { HeadScene } from "../head/scene.ts";
import type { HeadMode } from "../head/skull.ts";
import type { HeadChoice, HeadLook } from "../head-view.ts";
import { loudness } from "../voice/sound.ts";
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

function Face({ mode }: { readonly mode: HeadMode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<HeadScene | null>(null);
  const [drawn, setDrawn] = useState(true);
  useEffect(() => {
    const element = canvas.current;
    if (element === null) {
      return;
    }
    const made = HeadScene.on(element, () => loudness.now);
    scene.current = made;
    setDrawn(made !== null);
    const look = (event: MouseEvent) => {
      const box = element.getBoundingClientRect();
      made?.look((event.clientX - box.x - box.width / 2) / box.width, (event.clientY - box.y - box.height / 2) / box.height);
    };
    window.addEventListener("mousemove", look);
    return () => {
      window.removeEventListener("mousemove", look);
      made?.close();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    if (scene.current !== null) {
      scene.current.mode = mode;
    }
  }, [mode]);
  return (
    <div className="relative grid h-[222px] w-[296px] place-items-center">
      <canvas ref={canvas} role="img" aria-label="VENOM" className="absolute inset-0 h-full w-full" />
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
