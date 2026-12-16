import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { HeadScene, type HeadMode } from "../head/scene.ts";
import { talkingMs, type HeadChoice, type HeadView } from "../head-view.ts";
import { Emblem } from "./Emblem.tsx";
import { Icon } from "./Icon.tsx";

const solid = "bg-linear-to-b from-[rgba(16,28,20,0.97)] to-[rgba(3,7,5,0.98)] shadow-[0_0_0_1px_rgba(77,255,138,0.35),0_14px_30px_-14px_rgba(0,0,0,0.9)] light:from-[#ffffff] light:to-[#f6faf7] light:shadow-[0_0_0_1px_#cfe6d7,0_14px_28px_-16px_rgba(20,60,35,0.5)]";

export interface HeadProps {
  readonly view: HeadView;
  readonly busy: boolean;
  readonly stop: ReactNode;
  readonly onSay: (words: string) => void;
  readonly onChoose: (choice: HeadChoice) => void;
  readonly onHide: () => void;
  readonly onThrough: (through: boolean) => void;
}

function useTalking(mood: HeadView["mood"], words: string): boolean {
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    setTalking(mood === "talk");
    const timer = window.setTimeout(() => setTalking(false), talkingMs(words));
    return () => window.clearTimeout(timer);
  }, [mood, words]);
  return talking;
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
    const made = HeadScene.on(element);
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

export function Head({ view, busy, stop, onSay, onChoose, onHide, onThrough }: HeadProps) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(false);
  const talking = useTalking(view.mood, view.words);
  const typing = text.trim().length > 0;
  const mode: HeadMode = typing ? "listen" : view.mood === "think" ? "think" : talking ? "talk" : "rest";

  useEffect(() => setPicked(false), [view.words]);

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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typing && !busy) {
      onSay(text.trim());
      setText("");
    }
  };

  return (
    <div className="flex w-[380px] flex-col items-center">
      <Face mode={mode} />
      <p data-solid aria-live="polite" className={`-mt-1 max-h-[180px] max-w-full overflow-y-auto rounded-[20px] px-4 py-1.5 text-center text-[16px] leading-snug font-semibold text-balance whitespace-pre-line text-ink ${solid}`}>
        {view.words}
      </p>
      {view.choices.length > 0 && (
        <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2">
          {view.choices.map((choice) => (
            <button
              key={choice.words}
              data-solid
              type="button"
              disabled={picked}
              onClick={() => {
                setPicked(true);
                onChoose(choice);
              }}
              className={`min-h-10 max-w-full truncate rounded-full px-4 text-[15px] font-semibold transition-transform active:scale-95 disabled:opacity-50 ${choice.kind === "approve" ? "glossy" : `text-ink ${solid}`}`}
            >
              {choice.words}
            </button>
          ))}
        </div>
      )}
      <form data-solid onSubmit={submit} className={`mt-2 flex h-11 w-[300px] items-center gap-1.5 rounded-full pr-1 pl-4 ${solid}`}>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Tell VENOM the next thing"
          placeholder={view.busy ? "Add something..." : "Say the next thing..."}
          maxLength={2000}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-muted"
        />
        {typing ? (
          <button type="submit" disabled={busy} aria-label="Send" className="glossy grid h-9 w-9 shrink-0 place-items-center rounded-full transition-transform active:scale-95 disabled:opacity-45">
            <Icon name="send" className="h-4 w-4" />
          </button>
        ) : (
          view.busy && stop
        )}
        <button type="button" onClick={onHide} aria-label="Hide" title="Hide (I stay near the clock)" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:text-red-400">
          <Icon name="cross" className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
