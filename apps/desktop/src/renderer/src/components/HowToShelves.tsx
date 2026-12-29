import type { HowTo } from "@venom/contracts";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { lastedWords, lookOf, onShelf, provenWords, type HowToShelf } from "../howto-view.ts";
import { findHowTos } from "../howtos-state.ts";
import { sinceWords } from "../move-words.ts";
import { ThingScene } from "../thing-scene.ts";
import { kindIcon } from "./howto-looks.ts";
import { Icon } from "./Icon.tsx";
import "../shelves.css";

export interface ShelfRun {
  readonly busy: boolean;
  readonly stepwise: boolean;
  onStepwise(): void;
  onApply(): void;
}

export interface HowToShelvesProps {
  readonly howtos: readonly HowTo[];
  readonly loaded: boolean;
  readonly shown: boolean;
  readonly run: (howto: HowTo) => ShelfRun;
  readonly onOpen: (howto: HowTo) => void;
  readonly onPin: (howto: HowTo) => void;
  readonly onForget: (howto: HowTo) => void;
  readonly onForgetAll: (howtos: readonly HowTo[]) => Promise<void>;
  readonly onTell: () => void;
  readonly onSave: () => void;
}

const shelves: readonly { readonly id: HowToShelf; readonly name: string }[] = [
  { id: "all", name: "All" },
  { id: "pinned", name: "Pinned" },
  { id: "self", name: "By itself" },
  { id: "taught", name: "Taught" },
];
const learnedWords: Record<HowTo["learned"], string> = { self: "Learned by itself", job: "From a job", tell: "Taught by you", show: "Shown by you" };

export function HowToShelves({ howtos, loaded, shown: visible, run, onOpen, onPin, onForget, onForgetAll, onTell, onSave }: HowToShelvesProps) {
  const [query, setQuery] = useState("");
  const [shelf, setShelf] = useState<HowToShelf>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [clearing, setClearing] = useState<"no" | "sure" | "now">("no");
  const [theme, setTheme] = useState(() => document.documentElement.dataset["theme"]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ThingScene | null>(null);
  const now = Date.now();
  const shown = findHowTos(howtos, query).filter((howto) => onShelf(howto, shelf));
  const chosen = howtos.find(({ id }) => id === picked) ?? shown[0] ?? howtos[0] ?? null;
  const things = useMemo(() => howtos.map((howto) => ({ id: howto.id, look: lookOf(howto) })), [howtos]);
  const own = howtos.filter((howto) => howto.learned === "self" && !howto.pinned);
  const running = chosen === null ? null : run(chosen);

  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(document.documentElement.dataset["theme"]));
    watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (canvas.current === null) {
      return;
    }
    try {
      const made = new ThingScene(canvas.current);
      scene.current = made;
      return () => {
        scene.current = null;
        made.close();
      };
    } catch {
      return;
    }
  }, []);

  useEffect(() => scene.current?.show(things, chosen?.id ?? null), [chosen?.id, theme, things]);
  useEffect(() => scene.current?.run(visible), [visible]);

  const tint = chosen === null ? undefined : ({ "--tint": lookOf(chosen).light } as CSSProperties);

  return (
    <section className={visible ? "shelves" : "shelves hidden"} style={tint} aria-label="How-tos">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="shelves-left">
        <div className="shelves-bar">
          <label>
            <Icon name="search" className="h-[17px] w-[17px]" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a how-to" />
          </label>
          <div role="tablist" aria-label="Which how-tos">
            {shelves.map(({ id, name }) => (
              <button key={id} type="button" role="tab" aria-selected={id === shelf} onClick={() => setShelf(id)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        {shelf === "self" && own.length > 0 && (
          <div className="shelves-clear">
            {clearing === "no" ? (
              <button type="button" onClick={() => setClearing("sure")}>
                <Icon name="trash" className="h-4 w-4" />
                Delete all {own.length}
              </button>
            ) : (
              <>
                <span>{clearing === "now" ? "Deleting" : `Delete ${own.length} for good? Pinned ones stay.`}</span>
                <button
                  type="button"
                  className="shelves-red"
                  disabled={clearing === "now"}
                  onClick={() => {
                    setClearing("now");
                    void onForgetAll(own).finally(() => setClearing("no"));
                  }}
                >
                  Delete all
                </button>
                <button type="button" autoFocus disabled={clearing === "now"} onClick={() => setClearing("no")}>
                  Keep them
                </button>
              </>
            )}
          </div>
        )}
        {loaded && shown.length === 0 && <p className="shelves-empty">{howtos.length === 0 ? "Nothing kept yet. Save a finished job, or teach VENOM your way." : "Nothing here"}</p>}
        <ul data-things>
          {shown.map((howto) => (
            <li key={howto.id}>
              <button type="button" className="shelves-pick" aria-current={howto.id === chosen?.id} onClick={() => setPicked(howto.id)}>
                <span className="shelves-spot" data-thing={howto.id} />
                <span className="shelves-ledge" />
                <strong>{howto.name}</strong>
                <small>{[provenWords(howto), lastedWords(howto.seconds)].filter((part) => part !== null).join(" · ")}</small>
              </button>
              {howto.pinned && <Icon name="memory" className="shelves-pin h-4 w-4" />}
              {howto.id === leaving ? (
                <div className="shelves-sure" role="group" aria-label={`Delete ${howto.name}?`}>
                  <button
                    type="button"
                    onClick={() => {
                      setLeaving(null);
                      onForget(howto);
                    }}
                  >
                    Delete
                  </button>
                  <button type="button" autoFocus onClick={() => setLeaving(null)}>
                    Keep
                  </button>
                </div>
              ) : (
                <button type="button" className="shelves-bin" aria-label={`Delete ${howto.name}`} title="Delete" onClick={() => setLeaving(howto.id)}>
                  <Icon name="trash" className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      <aside className="shelves-right">
        <div className="shelves-teach">
          <button type="button" onClick={onSave}>
            <Icon name="list" className="h-4 w-4" />
            Save a job
          </button>
          <button type="button" onClick={onTell}>
            <Icon name="keyboard" className="h-4 w-4" />
            Teach VENOM
          </button>
        </div>
        {chosen !== null && running !== null && (
          <>
            <div className="shelves-hero" data-hero />
            <h3>{chosen.name}</h3>
            <p>{[learnedWords[chosen.learned], chosen.app, sinceWords(chosen.updated_at, now)].filter((part) => part !== null).join(" · ")}</p>
            <ol key={chosen.id}>
              {chosen.steps.map((step) => (
                <li key={step.number}>
                  <b>{step.number}</b>
                  <Icon name={kindIcon[step.kind]} className="h-4 w-4" />
                  <span>
                    {step.said}
                    {step.note !== null && <em>{step.note}</em>}
                  </span>
                </li>
              ))}
            </ol>
            <div className="shelves-dock">
              <button type="button" className="shelves-apply" disabled={running.busy} onClick={running.onApply}>
                <Icon name="play" className="h-4 w-4" />
                {running.busy ? "Starting" : "Apply"}
              </button>
              <button type="button" role="switch" aria-checked={running.stepwise} title="VENOM asks before each step" onClick={running.onStepwise}>
                Ask each step
                <i />
              </button>
              <button type="button" aria-pressed={chosen.pinned} aria-label={chosen.pinned ? "Unpin" : "Pin to the top"} title={chosen.pinned ? "Unpin" : "Pin to the top"} onClick={() => onPin(chosen)}>
                <Icon name="memory" className="h-[18px] w-[18px]" />
              </button>
              <button type="button" aria-label="Notes and name" title="Notes and name" onClick={() => onOpen(chosen)}>
                <Icon name="pencil" className="h-[18px] w-[18px]" />
              </button>
            </div>
          </>
        )}
      </aside>
    </section>
  );
}
