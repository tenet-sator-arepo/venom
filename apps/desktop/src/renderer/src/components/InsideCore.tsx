import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Comprehension } from "@venom/contracts";
import { insideBubbles, type InsideBubble, type TalkLine } from "../jobs-view.ts";
import { button } from "../ui.ts";
import { Icon } from "./Icon.tsx";

export type TalkMode = "ask" | "add";

export interface InsideOrigin {
  readonly x: number;
  readonly y: number;
}

export interface InsideCoreProps {
  readonly origin: InsideOrigin;
  readonly understanding: Comprehension | null;
  readonly thinking: boolean;
  readonly trouble: string | null;
  readonly notes: readonly string[];
  readonly talk: readonly TalkLine[];
  readonly onSend: (text: string, mode: TalkMode) => void;
  readonly onAnswer: (question: string, choice: string) => void;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}

const leaveMs = 420;

const slots: readonly (readonly [number, number])[] = [
  [24, 15],
  [76, 13],
  [85, 52],
  [16, 60],
  [50, 4],
  [50, 95],
  [80, 86],
];

const toneDot: Record<InsideBubble["tone"], string> = {
  neon: "glossy",
  added: "glossy",
  gold: "glossy-amber",
};

const toneNode: Record<InsideBubble["tone"], string> = {
  neon: "",
  added: "inside-node-added inside-born",
  gold: "inside-node-gold",
};

const placeholders: Record<TalkMode, string> = {
  ask: "Ask VENOM if it understood something",
  add: "Tell VENOM what to add to the job",
};

function Sphere({ sure, thinking }: { readonly sure: number | null; readonly thinking: boolean }) {
  return (
    <div className="absolute top-1/2 left-1/2 aspect-square w-[min(250px,52%)] -translate-x-1/2 -translate-y-1/2" role="img" aria-label={thinking ? "VENOM is thinking" : `${sure ?? 0} percent sure`}>
      <svg viewBox="0 0 250 250" className={`absolute -inset-[16%] h-[132%] w-[132%] ${thinking ? "holo-spin-fast" : "inside-spin-gold"}`} aria-hidden="true">
        <circle cx="125" cy="125" r="120" fill="none" stroke="var(--holo-gold)" strokeWidth="2" strokeDasharray="26 600" />
      </svg>
      <svg viewBox="0 0 250 250" className="holo-spin-back absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx="125" cy="125" r="118" fill="none" stroke="var(--holo-neon)" strokeWidth="1.5" strokeDasharray="60 20 6 20" />
      </svg>
      <span className="inside-sphere holo-breathe absolute inset-[10%] rounded-full" aria-hidden="true" />
      <span className="absolute inset-0 flex flex-col items-center justify-center text-[#03140a]">
        {thinking ? (
          <span key="thinking" className="flex gap-1.5" aria-hidden="true">
            {[0, 1, 2].map((dot) => (
              <span key={dot} className="inside-think h-3 w-3 rounded-full bg-[#03140a]" style={{ animationDelay: `${dot * 0.18}s` }} />
            ))}
          </span>
        ) : (
          <span key="sure" className="text-[46px] leading-none font-extrabold italic tabular-nums">
            {sure ?? 0}%
          </span>
        )}
        <span className="mt-1.5 text-[12px] font-bold tracking-[0.18em] uppercase">{thinking ? "Thinking" : "Understood"}</span>
      </span>
    </div>
  );
}

function Stage({ understanding, thinking, notes }: { readonly understanding: Comprehension | null; readonly thinking: boolean; readonly notes: readonly string[] }) {
  const bubbles = insideBubbles(understanding, notes);
  return (
    <div className="relative min-h-[440px] min-w-0 flex-1">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <g fill="none" stroke="var(--holo-neon)" strokeWidth="1" opacity="0.45" vectorEffect="non-scaling-stroke">
          <ellipse cx="50" cy="50" rx="46" ry="30" vectorEffect="non-scaling-stroke" />
          <ellipse cx="50" cy="50" rx="36" ry="22" transform="rotate(-12 50 50)" vectorEffect="non-scaling-stroke" />
          <ellipse cx="50" cy="50" rx="26" ry="16" transform="rotate(14 50 50)" vectorEffect="non-scaling-stroke" />
        </g>
        <g className="inside-dash" stroke="var(--holo-neon)" strokeWidth="1.4" strokeDasharray="4 8">
          {bubbles.map((bubble, index) => {
            const [x, y] = slots[index] ?? [50, 50];
            return <line key={bubble.key} x1="50" y1="50" x2={x} y2={y} vectorEffect="non-scaling-stroke" />;
          })}
        </g>
      </svg>
      <Sphere sure={understanding?.sure ?? null} thinking={thinking} />
      <ul aria-label="What VENOM is holding">
        {bubbles.map((bubble, index) => {
          const [x, y] = slots[index] ?? [50, 50];
          return (
            <li key={bubble.key} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x}%`, top: `${y}%` }}>
              <span className={`inside-node inside-bob flex max-w-[240px] items-center gap-2 rounded-full py-1.5 pr-3.5 pl-1.5 text-[13px] font-semibold whitespace-nowrap text-ink ${toneNode[bubble.tone]}`} style={{ animationDelay: `${-index * 0.9}s` }}>
                <span className={`${toneDot[bubble.tone]} grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full`} aria-hidden="true">
                  <Icon name={bubble.icon} className="h-[13px] w-[13px]" />
                </span>
                <span className="truncate">{bubble.text}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Seen({ understanding, thinking, trouble, onRetry }: { readonly understanding: Comprehension | null; readonly thinking: boolean; readonly trouble: string | null; readonly onRetry: () => void }) {
  if (understanding === null) {
    return (
      <section aria-label="What I understood" className="inside-glass flex flex-col gap-3 rounded-[24px] p-5">
        <h3 className="holo-label holo-neon text-[12px] tracking-[0.16em]">The job, as I see it</h3>
        {trouble === null || thinking ? (
          <>
            <p className="text-[15px] leading-relaxed text-ink-muted">Reading your job and every file, page by page.</p>
            {[86, 70, 78].map((width) => (
              <span key={width} className="h-3 animate-pulse rounded-full bg-[var(--holo-line)] motion-reduce:animate-none" style={{ width: `${width}%` }} />
            ))}
          </>
        ) : (
          <>
            <p className="holo-gold flex items-start gap-2 text-[14px] leading-relaxed">
              <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
              {trouble}
            </p>
            <button type="button" onClick={onRetry} className={`${button.secondary} self-start`}>
              <Icon name="retry" className="h-4 w-4" />
              Try again
            </button>
          </>
        )}
      </section>
    );
  }
  return (
    <section aria-label="What I understood" className="inside-glass flex min-h-0 flex-col gap-4 overflow-y-auto rounded-[24px] p-5">
      <div>
        <h3 className="holo-label holo-neon text-[12px] tracking-[0.16em]">The job, as I see it</h3>
        <p className="mt-2 text-[15px] leading-relaxed text-ink">{understanding.goal}</p>
      </div>
      <ol className="flex flex-col gap-1.5 text-[14px] text-ink">
        {understanding.steps.map((step, index) => (
          <li key={`${index}:${step}`} className="flex gap-2.5">
            <span className="holo-neon font-mono">{String(index + 1).padStart(2, "0")}</span>
            {step}
          </li>
        ))}
      </ol>
      <p className="holo-field flex items-start gap-2.5 rounded-[12px] px-3 py-2.5 text-[14px] text-ink">
        <Icon name="send" className="holo-neon mt-0.5 h-4 w-4 shrink-0" />
        <span>
          <span className="holo-label holo-neon text-[11px]">I hand you</span>
          <span className="block">{understanding.deliverable}</span>
        </span>
      </p>
      {understanding.files.length > 0 && (
        <ul className="flex flex-col gap-2.5" aria-label="Your files, as I read them">
          {understanding.files.map((file) => (
            <li key={file.name} className="holo-field rounded-[12px] px-3 py-2.5">
              <span className="flex items-center gap-2">
                <Icon name="file" className="holo-neon h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-ink">{file.name}</span>
              </span>
              <p className="mt-1 text-[13.5px] leading-relaxed text-ink-muted">{file.about}</p>
              {file.points.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1 text-[13px] text-ink">
                  {file.points.map((point) => (
                    <li key={point} className="flex gap-2">
                      <span className="holo-neon">•</span>
                      {point}
                    </li>
                  ))}
                </ul>
              )}
              {file.sections.length > 0 && (
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {file.sections.map((section) => (
                    <span key={section} className="holo-pill">
                      {section}
                    </span>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Talk({ understanding, thinking, talk, onSend, onAnswer }: { readonly understanding: Comprehension | null; readonly thinking: boolean; readonly talk: readonly TalkLine[]; readonly onSend: (text: string, mode: TalkMode) => void; readonly onAnswer: (question: string, choice: string) => void }) {
  const [mode, setMode] = useState<TalkMode>("ask");
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [talk.length, thinking]);

  useEffect(() => {
    input.current?.focus();
  }, [mode]);

  const send = () => {
    const said = text.trim();
    if (said === "" || thinking) {
      return;
    }
    onSend(said, mode);
    setText("");
  };

  return (
    <section aria-label="Talk with VENOM" className="inside-glass flex min-h-[360px] min-w-0 flex-col gap-3 rounded-[24px] p-[18px]">
      {understanding !== null && understanding.open.length > 0 && (
        <div className="flex flex-col gap-2">
          {understanding.open.map((item) => (
            <div key={item.question} className="holo-edge holo-edge-gold">
              <div className="holo-cut px-3.5 py-3">
                <p className="holo-gold flex items-start gap-2 text-[14px] font-semibold">
                  <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
                  {item.question}
                </p>
                {item.choices.length > 0 && (
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {item.choices.map((choice) => (
                      <button key={choice} type="button" disabled={thinking} onClick={() => onAnswer(item.question, choice)} className="holo-chip">
                        {choice}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1" aria-live="polite">
        {talk.length === 0 && !thinking && <p className="m-auto max-w-[30ch] text-center text-[14px] text-ink-muted">Ask me anything about the job, or add what I should keep in mind.</p>}
        {talk.map((line) =>
          line.speaker === "user" ? (
            <div key={line.key} className="holo-rise flex justify-end">
              <span className="inside-me max-w-[80%] rounded-[18px_18px_4px_18px] px-3.5 py-2.5 text-[14px] leading-relaxed text-ink">{line.text}</span>
            </div>
          ) : (
            <div key={line.key} className="holo-rise flex items-end gap-2.5">
              <span className={`${line.local ? "glossy-amber" : "glossy"} grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[12px] font-extrabold`} aria-hidden="true">
                V
              </span>
              <span className={`inside-venom max-w-[82%] rounded-[18px_18px_18px_4px] px-3.5 py-2.5 text-[14px] leading-relaxed ${line.local ? "holo-gold" : "text-ink"}`}>{line.text}</span>
            </div>
          ),
        )}
        {thinking && (
          <div className="flex items-end gap-2.5">
            <span className="glossy grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[12px] font-extrabold" aria-hidden="true">
              V
            </span>
            <span className="inside-venom flex gap-1.5 rounded-[18px_18px_18px_4px] px-4 py-3.5" aria-label="VENOM is thinking">
              {[0, 1, 2].map((dot) => (
                <span key={dot} className="inside-think h-2 w-2 rounded-full bg-[var(--holo-neon)]" style={{ animationDelay: `${dot * 0.18}s` }} />
              ))}
            </span>
          </div>
        )}
        <div ref={end} />
      </div>

      <div className="flex gap-2" role="radiogroup" aria-label="What you are doing">
        {(["ask", "add"] as const).map((each) => (
          <button key={each} type="button" role="radio" aria-checked={mode === each} onClick={() => setMode(each)} className={`inside-mode ${mode === each ? "inside-mode-on" : ""}`}>
            <Icon name={each === "ask" ? "chat" : "plus"} className="h-3.5 w-3.5" />
            {each === "ask" ? "Ask" : "Add to understanding"}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <label htmlFor="inside-say" className="sr-only">
          {placeholders[mode]}
        </label>
        <input
          ref={input}
          id="inside-say"
          value={text}
          maxLength={mode === "add" ? 600 : 2000}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              send();
            }
          }}
          placeholder={placeholders[mode]}
          className="holo-field h-12 min-w-0 flex-1 rounded-full px-[18px] text-[14px] text-ink outline-none placeholder:text-ink-muted focus:border-[var(--holo-neon)]"
        />
        <button type="button" aria-label="Send" disabled={text.trim() === "" || thinking} onClick={send} className="glossy grid h-12 w-12 shrink-0 place-items-center rounded-full transition-[filter,transform] duration-200 ease-ui hover:brightness-110 active:scale-95 disabled:opacity-45">
          <Icon name="send" className="h-[18px] w-[18px]" />
        </button>
      </div>
    </section>
  );
}

export function InsideCore({ origin, understanding, thinking, trouble, notes, talk, onSend, onAnswer, onRetry, onClose }: InsideCoreProps) {
  const [leaving, setLeaving] = useState(false);

  const leave = useCallback(() => {
    setLeaving(true);
    window.setTimeout(onClose, leaveMs);
  }, [onClose]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        leave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Inside VENOM" className={`holo inside fixed inset-0 z-50 flex flex-col overflow-hidden ${leaving ? "inside-leave" : "inside-enter"}`} style={{ transformOrigin: `${origin.x}px ${origin.y}px` }}>
      <div className="inside-deep pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="inside-stars pointer-events-none absolute inset-0" aria-hidden="true" />

      <header className="relative flex flex-wrap items-center justify-between gap-4 px-7 pt-6 pb-4">
        <div>
          <span className="holo-neon font-mono text-[12px] tracking-[0.3em] uppercase">Inside VENOM</span>
          <h2 className="mt-0.5 text-[28px] leading-tight font-extrabold text-ink italic">What I understood</h2>
        </div>
        <button type="button" onClick={leave} className={button.secondary}>
          <Icon name="cross" className="h-4 w-4" />
          Back to the job
        </button>
      </header>

      <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto px-7 pb-7 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)_minmax(320px,420px)] lg:overflow-hidden">
        <div className="flex min-h-0 flex-col lg:order-1">
          <Seen understanding={understanding} thinking={thinking} trouble={trouble} onRetry={onRetry} />
        </div>
        <div className="flex min-h-0 lg:order-2">
          <Stage understanding={understanding} thinking={thinking} notes={notes} />
        </div>
        <div className="flex min-h-0 flex-col lg:order-3">
          <Talk understanding={understanding} thinking={thinking} talk={talk} onSend={onSend} onAnswer={onAnswer} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
