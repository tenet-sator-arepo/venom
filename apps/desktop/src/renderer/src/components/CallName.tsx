import { useEffect, useRef, useState } from "react";
import type { VenomBridge } from "../../../shared/bridge.ts";
import { button, field } from "../ui.ts";
import { useWake } from "../use-ear.ts";
import { allowMicrophone } from "../voice/consent.ts";
import { record } from "../voice/sound.ts";
import { troubleOf, troubleWords } from "../voice/trouble.ts";
import { Icon } from "./Icon.tsx";
import { Switch } from "./Switch.tsx";

const times = 4;
const pauseMs = 700;
const breathMs = 700;
const usual = "Hey VENOM";

type Lesson = { readonly kind: "closed" } | { readonly kind: "naming" } | { readonly kind: "saying"; readonly done: number; readonly ready: boolean } | { readonly kind: "getting" } | { readonly kind: "keeping" };

export function CallName({ bridge }: { readonly bridge: VenomBridge }) {
  const view = useWake(bridge);
  const [lesson, setLesson] = useState<Lesson>({ kind: "closed" });
  const [name, setName] = useState(usual);
  const [problem, setProblem] = useState<string | null>(null);
  const turn = useRef<AbortController | null>(null);

  useEffect(() => () => turn.current?.abort(), []);

  const stop = (words: string | null) => {
    turn.current?.abort();
    setProblem(words);
    setLesson({ kind: words === null ? "closed" : "naming" });
  };

  const teach = async () => {
    const own = new AbortController();
    turn.current = own;
    setProblem(null);
    setLesson({ kind: "getting" });
    const ready = await bridge.wakeReady();
    if (own.signal.aborted) {
      return;
    }
    if (!ready.ok) {
      stop(ready.reason);
      return;
    }
    allowMicrophone(true);
    await bridge.wakeTurn(false);
    const sounds: Float32Array[] = [];
    while (sounds.length < times && !own.signal.aborted) {
      setLesson({ kind: "saying", done: sounds.length, ready: true });
      const sound = await record(own.signal, pauseMs).catch((error: unknown) => ({ trouble: troubleOf(error) }));
      if (own.signal.aborted) {
        return;
      }
      if (!(sound instanceof Float32Array)) {
        stop(sound === null ? "I didn't hear you, buddy. Try again a little closer." : troubleWords.computer[sound.trouble]);
        return;
      }
      sounds.push(sound);
      setLesson({ kind: "saying", done: sounds.length, ready: false });
      await new Promise((resolve) => setTimeout(resolve, breathMs));
    }
    if (own.signal.aborted) {
      return;
    }
    setLesson({ kind: "keeping" });
    const learnt = await bridge.wakeLearn(name.trim(), sounds);
    if (!own.signal.aborted) {
      stop(learnt.ok ? null : learnt.reason);
    }
  };

  if (view === null) {
    return null;
  }
  const known = view.name;
  return (
    <div className="flex flex-col gap-3 py-2">
      <div className="flex items-center gap-3">
        <span className="tile-green grid h-9 w-9 shrink-0 place-items-center rounded-[11px]">
          <Icon name="chat" className="h-[18px] w-[18px]" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14.5px] font-semibold text-ink">Call me by name</span>
          <span className="text-[12.5px] leading-snug text-ink-muted">{known === null ? "Teach me the name you want to call" : view.on ? `Say "${known}" and I listen` : `I know "${known}", but I'm not listening`}</span>
        </span>
        {known !== null && <Switch on={view.on} label="Listen for my name" disabled={lesson.kind !== "closed"} hint={view.on ? "Stop listening for my name" : "Listen for my name"} onFlip={() => void bridge.wakeTurn(!view.on)} />}
      </div>
      {lesson.kind === "closed" && (
        <button type="button" onClick={() => setLesson({ kind: "naming" })} className={`${button.compact} self-start`}>
          <Icon name="mic" className="h-3.5 w-3.5" />
          {known === null ? "Teach me my name" : "Teach me a new name"}
        </button>
      )}
      {lesson.kind === "naming" && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void teach();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] text-ink-muted">Any name, in any language. Two words work best.</span>
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder={usual} className={field.text} />
          </label>
          {problem !== null && <p role="alert" className={field.error}>{problem}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => stop(null)} className={button.gateCancel}>
              Not now
            </button>
            <button type="submit" disabled={name.trim() === ""} className={button.gateApprove}>
              Start
            </button>
          </div>
        </form>
      )}
      {(lesson.kind === "getting" || lesson.kind === "saying" || lesson.kind === "keeping") && (
        <div className="flex flex-col items-center gap-3 py-1 text-center">
          <p aria-live="polite" className="text-[17px] leading-snug font-bold text-ink">
            {lesson.kind === "getting" ? "Getting ready..." : lesson.kind === "keeping" ? "Learning it..." : lesson.ready ? `Say "${name.trim()}"` : lesson.done === times ? "Thank you, buddy" : "Good. Once more"}
          </p>
          <span className="flex gap-2">
            {Array.from({ length: times }, (_, index) => (
              <span key={index} className={`h-2.5 w-2.5 rounded-full ${lesson.kind === "keeping" || (lesson.kind === "saying" && index < lesson.done) ? "bg-green-400 shadow-[0_0_8px_rgba(77,255,124,0.9)]" : lesson.kind === "saying" && index === lesson.done && lesson.ready ? "animate-pulse bg-green-400/50" : "bg-white/15 light:bg-[#d5e2da]"}`} />
            ))}
          </span>
          <button type="button" onClick={() => stop(null)} className={button.mini}>
            Cancel
          </button>
        </div>
      )}
      <p className="text-[12.5px] leading-snug text-ink-muted">I listen for my name only on this computer. Nothing is sent before you say it. While I listen, my icon near the clock has a green dot on its left.</p>
    </div>
  );
}
