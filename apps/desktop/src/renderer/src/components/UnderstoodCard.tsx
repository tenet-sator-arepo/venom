import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Comprehension } from "@venom/contracts";
import { rowTone, type ExploreRow } from "../explore-view.ts";
import { button } from "../ui.ts";
import { useCounted } from "../use-counted.ts";
import { KindMark } from "./ExplorePanel.tsx";
import { Icon } from "./Icon.tsx";
import { WindowControls } from "./WindowControls.tsx";

export type PanelSize = "small" | "min" | "full";

export interface UnderstoodCardProps {
  readonly understanding: Comprehension | null;
  readonly thinking: boolean;
  readonly trouble: string | null;
  readonly rows: readonly ExploreRow[];
  readonly onAsk: (text: string) => void;
  readonly onRetry: () => void;
  readonly onSize: (size: PanelSize) => void;
}

function Sure({ understanding, thinking, size }: { readonly understanding: Comprehension | null; readonly thinking: boolean; readonly size: string }) {
  const percent = useCounted(understanding?.sure ?? 0);
  return (
    <span className={`ux-orb ${size} shrink-0 text-[15px] font-extrabold italic tabular-nums ${thinking ? "animate-pulse motion-reduce:animate-none" : ""}`} aria-hidden="true">
      <span className="relative z-[1]">{thinking && understanding === null ? "…" : `${percent}%`}</span>
    </span>
  );
}

export function UnderstoodCard({ understanding, thinking, trouble, rows, onAsk, onRetry, onSize }: UnderstoodCardProps) {
  const [text, setText] = useState("");
  const ready = rows.filter((row) => row.state === "ready" && row.source !== null && row.source.kind !== "search");
  const busy = rows.some((row) => row.state === "working");
  const [arrived, setArrived] = useState(0);
  const seen = useRef(ready.length);
  useEffect(() => {
    if (busy || ready.length <= seen.current) {
      seen.current = Math.min(seen.current, ready.length);
      return;
    }
    seen.current = ready.length;
    setArrived((count) => count + 1);
  }, [busy, ready.length]);
  const send = () => {
    const said = text.trim();
    if (said === "" || thinking) {
      return;
    }
    onAsk(said);
    setText("");
  };
  return (
    <section key={arrived} aria-label="What I understood" className={`ux-card ux-card-live ux-arrive flex max-h-full min-h-0 flex-col gap-3.5 p-[18px]`}>
      <header className="flex shrink-0 items-center gap-3">
        <Sure understanding={understanding} thinking={thinking} size="h-[52px] w-[52px]" />
        <div className="min-w-0 flex-1">
          <span className="holo-neon font-mono text-[11px] tracking-[0.3em] uppercase">Inside VENOM</span>
          <h3 className="text-[21px] leading-tight font-extrabold text-ink italic">What I understood</h3>
        </div>
        <WindowControls
          controls={[
            { label: "Minimize", icon: "dash", onPress: () => onSize("min") },
            { label: "Open big", icon: "expand", onPress: () => onSize("full") },
          ]}
        />
      </header>

      <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 [&>*]:shrink-0">
      {understanding === null ? (
        thinking || trouble === null ? (
          <div className="flex flex-col gap-2.5">
            <p className="text-[14px] leading-relaxed text-ink-muted">{thinking ? "I am reading your job to understand it. The plan comes after you save it…" : ready.length > 0 ? `${ready.length} ${ready.length === 1 ? "source is" : "sources are"} explored. I start thinking about ${ready.length === 1 ? "it" : "them"} by myself.` : "I am listening. I start the moment you stop writing."}</p>
            {!thinking && ready.length > 0 && (
              <span className="flex flex-wrap gap-2">
                {ready.slice(0, 4).map((row, index) => (
                  <span key={row.id} className={`ux-node ux-pop tone-${rowTone(row)} max-w-[200px]`} style={{ animationDelay: `${index * 90}ms` }}>
                    <KindMark tone={rowTone(row)} round size="" />
                    <span className="truncate">{row.source?.title}</span>
                  </span>
                ))}
              </span>
            )}
            {thinking && [86, 70, 78].map((width) => <span key={width} className="h-3 animate-pulse rounded-full bg-[var(--holo-line)] motion-reduce:animate-none" style={{ width: `${width}%` }} />)}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <p className="holo-gold flex items-start gap-2 text-[14px] leading-relaxed">
              <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
              {trouble}
            </p>
            <button type="button" onClick={onRetry} className={`${button.secondary} self-start`}>
              <Icon name="retry" className="h-4 w-4" />
              Try again
            </button>
          </div>
        )
      ) : (
        <>
          <div key={understanding.deliverable} className="ux-hand holo-rise px-3.5 py-3">
            <span className="holo-neon relative z-[1] font-mono text-[11px] tracking-[0.2em] uppercase">→ I hand you</span>
            <p className="relative z-[1] mt-1 text-[15px] text-ink">{understanding.deliverable}</p>
          </div>
          <ol className="flex flex-col gap-2">
            {understanding.steps.slice(0, 3).map((step, index) => (
              <li key={`${index}:${step}`} className="holo-rise flex gap-3 text-[14.5px] leading-snug text-ink" style={{ animationDelay: `${index * 180}ms`, animationFillMode: "backwards" }}>
                <span className="holo-neon pt-0.5 font-mono text-[12.5px]">{String(index + 1).padStart(2, "0")}</span>
                {step}
              </li>
            ))}
            {understanding.steps.length > 3 && (
              <li className="flex gap-3 text-[14px] text-ink-muted">
                <span className="pt-0.5 font-mono text-[12.5px]">+{understanding.steps.length - 3}</span>
                more {understanding.steps.length - 3 === 1 ? "step" : "steps"} in short
              </li>
            )}
          </ol>
          {ready.length > 0 && (
            <span className="grid grid-cols-2 gap-2">
              {ready.slice(0, 4).map((row) => (
                <span key={row.id} className={`ux-node tone-${rowTone(row)} min-w-0`}>
                  <KindMark tone={rowTone(row)} round size="" />
                  <span className="truncate">{row.source?.title}</span>
                </span>
              ))}
            </span>
          )}
          {thinking && (
            <p className="holo-neon flex animate-pulse items-center gap-2 text-[13.5px] font-semibold motion-reduce:animate-none" role="status">
              <Icon name="pulse" className="h-4 w-4 shrink-0" />
              Still understanding…
            </p>
          )}
          {!thinking && trouble !== null && (
            <button type="button" onClick={onRetry} className="holo-gold flex items-start gap-2 text-left text-[13.5px] font-semibold">
              <Icon name="retry" className="mt-0.5 h-4 w-4 shrink-0" />
              {trouble} Click to try again.
            </button>
          )}
          {understanding.open.length === 0 && understanding.missing[0] !== undefined && (
            <p className="holo-gold flex items-start gap-2 text-[13.5px] font-semibold">
              <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
              What holds me back: {understanding.missing[0]}
            </p>
          )}
          {understanding.open[0] !== undefined && (
            <button type="button" onClick={() => onSize("full")} className="holo-gold flex items-start gap-2 text-left text-[13.5px] font-semibold">
              <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
              {understanding.open[0].question}
            </button>
          )}
        </>
      )}

      </div>

      <div className="flex shrink-0 gap-2">
        <label htmlFor="understood-ask" className="sr-only">
          Ask VENOM, or add what it should keep in mind
        </label>
        <input
          id="understood-ask"
          value={text}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              send();
            }
          }}
          placeholder="Ask, or add what I should keep in mind"
          className="holo-field h-11 min-w-0 flex-1 rounded-full px-4 text-[14px] text-ink outline-none placeholder:text-ink-muted focus:border-[var(--holo-neon)]"
        />
        <button type="button" aria-label="Send" disabled={text.trim() === "" || thinking} onClick={send} className="glossy grid h-11 w-11 shrink-0 place-items-center rounded-full transition-[filter,transform] duration-200 ease-ui hover:brightness-110 active:scale-95 disabled:opacity-45">
          <Icon name="send" className="h-[17px] w-[17px]" />
        </button>
      </div>
    </section>
  );
}

export function UnderstoodPill({ understanding, thinking, onOpen }: { readonly understanding: Comprehension | null; readonly thinking: boolean; readonly onOpen: () => void }) {
  return createPortal(
    <button type="button" onClick={onOpen} className="ux-pill-dock holo" aria-label="Open what VENOM understood">
      <Sure understanding={understanding} thinking={thinking} size="h-10 w-10 text-[12px]" />
      <span className="flex flex-col items-start">
        <span className="holo-neon font-mono text-[10px] tracking-[0.24em] uppercase">Inside VENOM</span>
        <span className="text-[14px] font-bold text-ink">{thinking ? "Thinking…" : "What I understood"}</span>
      </span>
    </button>,
    document.body,
  );
}
