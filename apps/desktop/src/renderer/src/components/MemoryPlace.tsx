import { memoryLimits, type MemoryDraft, type MemoryItem, type MemoryType, type Task } from "@venom/contracts";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { matching, memoryTypes } from "../memory-state.ts";
import { sinceWords } from "../move-words.ts";
import type { HowTosState } from "../use-howtos.ts";
import type { LaterState } from "../use-later.ts";
import type { MemoryState } from "../use-memory.ts";
import { button, field, text } from "../ui.ts";
import { Choice } from "./Choice.tsx";
import { ForLater } from "./ForLater.tsx";
import { HowTos } from "./HowTos.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { Place } from "./Place.tsx";
import { Trouble } from "./Trouble.tsx";

const typeView: Record<MemoryType, { readonly label: string; readonly plural: string; readonly hint: string; readonly icon: IconName; readonly tile: string; readonly shade: string; readonly tag: string }> = {
  preference: {
    label: "Preference",
    plural: "Preferences",
    hint: "Shapes every answer",
    icon: "heart",
    tile: "bg-linear-to-b from-[#5cb8ff] to-[#1665e0]",
    shade: "#1665e0",
    tag: "text-[#3fa2ff] bg-[#3fa2ff]/[0.12] shadow-[0_0_0_1px_rgba(63,162,255,0.45)]",
  },
  fact: {
    label: "Fact",
    plural: "Facts",
    hint: "Recalled when it matters",
    icon: "file",
    tile: "bg-linear-to-b from-[#c3a6ff] to-[#7a3cf0]",
    shade: "#7a3cf0",
    tag: "text-[#9b7bff] bg-[#9b7bff]/[0.12] shadow-[0_0_0_1px_rgba(155,123,255,0.45)]",
  },
  event: {
    label: "Event",
    plural: "Events",
    hint: "Dates and plans",
    icon: "calendar",
    tile: "bg-linear-to-b from-[#ffc27a] to-[#e86f00]",
    shade: "#e86f00",
    tag: "text-[#ff9f43] bg-[#ff9f43]/[0.12] shadow-[0_0_0_1px_rgba(255,159,67,0.45)]",
  },
};

type Filter = MemoryType | "all";

type View = "know" | "howtos" | "later";

const count = new Intl.NumberFormat();

function cleaned(content: string): string {
  return content.replace(/\s+/gu, " ").trim();
}

function Draft({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  readonly initial: MemoryDraft;
  readonly submitLabel: string;
  readonly onSubmit: (draft: MemoryDraft) => Promise<boolean>;
  readonly onCancel?: () => void;
}) {
  const [content, setContent] = useState(initial.content);
  const [type, setType] = useState<MemoryType>(initial.type);
  const [busy, setBusy] = useState(false);
  const contentId = useId();
  const length = cleaned(content).length;
  const tooLong = length > memoryLimits.characters;
  const unchanged = cleaned(content) === initial.content && type === initial.type;
  const blocked = length === 0 || tooLong || busy || (onCancel !== undefined && unchanged);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (blocked) {
      return;
    }
    setBusy(true);
    const saved = await onSubmit({ type, content: cleaned(content) });
    setBusy(false);
    if (saved && onCancel === undefined) {
      setContent("");
    }
  }

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && onCancel !== undefined) {
      onCancel();
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      <label htmlFor={contentId} className="sr-only">
        What VENOM should remember
      </label>
      <textarea
        id={contentId}
        value={content}
        onChange={(event) => setContent(event.target.value)}
        onKeyDown={onKey}
        rows={1}
        maxLength={memoryLimits.characters * 2}
        placeholder="I prefer metric units and short answers"
        aria-invalid={tooLong}
        autoFocus={onCancel !== undefined}
        className={`${field.input} min-h-[96px]`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Choice label="Kind" value={type} options={memoryTypes.map((option) => ({ value: option, label: typeView[option].label, hint: typeView[option].hint, icon: typeView[option].icon }))} onChange={setType} />
        <div className="flex items-center gap-2">
          {length > memoryLimits.characters * 0.8 && (
            <span className={`tabular text-[11px] ${tooLong ? "text-red-400" : "text-ink-faint"}`}>
              {length}/{memoryLimits.characters}
            </span>
          )}
          {onCancel !== undefined && (
            <button type="button" onClick={onCancel} className={button.ghost}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={blocked} className={onCancel === undefined ? button.primary : button.compact}>
            <Icon name={onCancel === undefined ? "plus" : "check"} className="h-3.5 w-3.5" />
            {busy ? "Saving" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}

function Capacity({ used, limit }: { readonly used: number; readonly limit: number }) {
  const share = Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  return (
    <section aria-label="Memory space" className="panel flex flex-col gap-3 rounded-[22px] p-4">
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="hud text-[10px] text-ink-muted">Memory space</span>
          <span className="flex items-baseline gap-1.5">
            <span className="tabular text-[24px] leading-none font-bold text-ink">{count.format(used)}</span>
            <span className="text-[14px] text-ink-muted">of {count.format(limit)}</span>
          </span>
        </div>
        <span className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          <Icon name="shield" className="h-3.5 w-3.5 text-green-300" />
          Forget means gone for good
        </span>
      </div>
      <div className="relative h-3.5 rounded-full bg-white/[0.06] shadow-[inset_0_2px_5px_rgba(0,0,0,0.7),0_0_0_1px_rgba(255,255,255,0.08)] light:bg-[#e4ece7] light:shadow-[inset_0_2px_4px_rgba(20,60,35,0.15)]">
        <span className="absolute top-0.5 bottom-0.5 left-0.5 rounded-full bg-linear-to-b from-[#b4ffcc] via-[#2bf466] to-[#0d9a3a] shadow-[0_0_14px_-2px_rgba(34,229,95,0.95)]" style={{ width: `calc(${Math.max(share, used > 0 ? 3 : 0)}% - 4px)` }} />
      </div>
    </section>
  );
}

function Kinds({ items, filter, onFilter }: { readonly items: readonly MemoryItem[]; readonly filter: Filter; readonly onFilter: (filter: Filter) => void }) {
  const kinds: readonly { readonly value: Filter; readonly label: string; readonly hint: string; readonly icon: IconName; readonly tile: string; readonly shade: string; readonly total: number }[] = [
    { value: "all", label: "Everything", hint: "All I keep", icon: "memory", tile: "bg-linear-to-b from-[#9dffbd] via-[#22e55f] to-[#0b8a35]", shade: "#0b8a35", total: items.length },
    ...memoryTypes.map((type) => ({ value: type, label: typeView[type].plural, hint: typeView[type].hint, icon: typeView[type].icon, tile: typeView[type].tile, shade: typeView[type].shade, total: items.filter((item) => item.type === type).length })),
  ];
  return (
    <section aria-label="Kinds of memory" className="panel flex flex-col gap-2.5 rounded-[22px] p-4 lg:flex-1">
      <span className="hud text-[10px] text-ink-muted">Kinds of memory</span>
      <div role="tablist" aria-label="Kinds of memory" className="flex flex-col gap-2 lg:flex-1">
        {kinds.map((kind) => {
          const chosen = kind.value === filter;
          return (
            <button
              key={kind.value}
              type="button"
              role="tab"
              aria-selected={chosen}
              onClick={() => onFilter(kind.value)}
              className={`flex items-center gap-3.5 rounded-2xl px-3.5 py-2.5 text-left lg:flex-1 transition-[transform,box-shadow,border-color] duration-200 ease-ui active:scale-[0.99] ${chosen ? "glass-glow" : "glass hover:border-green-400/40"}`}
            >
              <span className={`tile grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] ${kind.tile}`} style={{ "--tile-shade": kind.shade } as React.CSSProperties}>
                <Icon name={kind.icon} className="h-[18px] w-[18px]" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15.5px] font-bold text-ink">{kind.label}</span>
                <span className="truncate text-[13px] text-ink-muted">{kind.hint}</span>
              </span>
              <span className="tabular font-mono text-[14px] font-bold text-ink">{kind.total}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ForgetGate({ item, onCancel, onConfirm }: { readonly item: MemoryItem; readonly onCancel: () => void; readonly onConfirm: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancel.current?.focus();
  }, []);

  return (
    <div role="alertdialog" aria-labelledby={`forget-${item.id}`} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-3">
      <p id={`forget-${item.id}`} className={text.support}>
        {item.source === "chat" ? "Forget this and the chat where you said it? This cannot be undone." : "Forget this for good? This cannot be undone."}
      </p>
      <div className="flex gap-2">
        <button ref={cancel} type="button" onClick={onCancel} className={button.gateCancel}>
          Keep it
        </button>
        <button type="button" onClick={onConfirm} className={button.gateApprove}>
          <Icon name="trash" className="h-3.5 w-3.5 text-status-wait" />
          <span>Forget</span>
        </button>
      </div>
    </div>
  );
}

function MemoryRow({ item, state }: { readonly item: MemoryItem; readonly state: MemoryState }) {
  const [mode, setMode] = useState<"view" | "edit" | "forget">("view");
  const [busy, setBusy] = useState(false);
  const view = typeView[item.type];

  async function forget() {
    setBusy(true);
    const forgotten = await state.forget(item.id);
    setBusy(false);
    if (!forgotten) {
      setMode("view");
    }
  }

  async function edit(draft: MemoryDraft) {
    const saved = await state.edit(item.id, draft);
    if (saved) {
      setMode("view");
    }
    return saved;
  }

  if (mode === "edit") {
    return (
      <li className="glass-glow rounded-2xl p-4">
        <Draft initial={{ type: item.type, content: item.content }} submitLabel="Save" onSubmit={edit} onCancel={() => setMode("view")} />
      </li>
    );
  }

  return (
    <li className="glass group rounded-2xl px-4 py-3 transition-[border-color] duration-200 ease-ui hover:border-line-strong">
      <div className="flex items-center gap-3.5">
        <span className={`inline-flex shrink-0 items-center rounded-[9px] px-2.5 py-1 font-mono text-[10.5px] font-bold tracking-[0.12em] uppercase ${view.tag}`}>{view.label}</span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words text-[16px] leading-snug text-ink">{item.content}</span>
          <span className="text-[12.5px] text-ink-muted">{sinceWords(item.updated_at, Date.now())}</span>
        </div>
        <span className="hud hidden shrink-0 text-[9.5px] text-ink-muted sm:inline">{item.source === "chat" ? "From chat" : "Added here"}</span>
        {mode === "view" && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={() => setMode("edit")} className={button.icon} aria-label={`Edit: ${item.content}`}>
              <Icon name="pencil" className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setMode("forget")} disabled={busy} className={`${button.icon} text-red-400 hover:border-red-400/50 hover:text-red-400`} aria-label={`Forget: ${item.content}`}>
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      {mode === "forget" && <ForgetGate item={item} onCancel={() => setMode("view")} onConfirm={() => void forget()} />}
    </li>
  );
}

function Tabs({ view, known, learned, kept, onView }: { readonly view: View; readonly known: number; readonly learned: number; readonly kept: number; readonly onView: (view: View) => void }) {
  const tabs: readonly { readonly value: View; readonly icon: IconName; readonly label: string; readonly total: number }[] = [
    { value: "know", icon: "memory", label: "Things I know", total: known },
    { value: "howtos", icon: "sparkle", label: "How-tos", total: learned },
    { value: "later", icon: "hourglass", label: "For later", total: kept },
  ];
  return (
    <div role="tablist" aria-label="Memory" className="flex shrink-0 gap-1">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={view === tab.value}
          onClick={() => onView(tab.value)}
          className={`relative z-[4] flex min-w-0 items-center justify-center gap-2 rounded-[15px] px-4 py-2 text-[13px] font-bold whitespace-nowrap sm:text-[15.5px] transition-[color,box-shadow] duration-200 ease-ui ${
            view === tab.value ? "pill-on" : "text-ink-muted hover:text-ink"
          }`}
        >
          <Icon name={tab.icon} className="h-4 w-4 shrink-0" />
          {tab.label}
          <span className="tabular rounded-lg bg-black/20 px-1.5 font-mono text-[11.5px] light:bg-[rgba(20,60,35,0.08)]">{tab.total}</span>
        </button>
      ))}
    </div>
  );
}

function Known({ state }: { readonly state: MemoryState }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const searchId = useId();
  const found = matching(state.items, query);
  const shown = filter === "all" ? found : found.filter((item) => item.type === filter);
  const full = state.items.length >= state.limit;
  const searching = query.trim() !== "";

  return (
    <div className="grid min-w-0 flex-1 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        {full ? (
          <p className="glass flex items-start gap-2 rounded-[20px] p-4 text-[14px] text-status-wait">
            <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Memory is full. Forget something to make room.</span>
          </p>
        ) : (
          <section aria-label="Add a memory" className="panel flex flex-col gap-3 rounded-[22px] p-4">
            <h3 className="flex items-center gap-2.5 text-[17px] font-bold text-ink">
              <Icon name="plus" className="h-[18px] w-[18px] text-green-400" />
              Add a memory
            </h3>
            <Draft initial={{ type: "fact", content: "" }} submitLabel="Remember" onSubmit={state.add} />
          </section>
        )}
        <Capacity used={state.items.length} limit={state.limit} />
        <Kinds items={found} filter={filter} onFilter={setFilter} />
      </div>

      <section aria-label="What I know" className="panel flex min-w-0 flex-col gap-3 rounded-[22px] p-4">
        {state.failure !== null && <Trouble reason={state.failure} />}
        <div className="relative">
          <label htmlFor={searchId} className="sr-only">
            Search memory
          </label>
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-4 h-[18px] w-[18px] -translate-y-1/2 text-ink-muted" />
          <input id={searchId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" className={`${field.text} h-12 py-0 pl-11`} />
        </div>

        {state.loaded && state.items.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <span className="tile-green grid h-14 w-14 place-items-center rounded-2xl">
              <Icon name="memory" className="h-7 w-7" />
            </span>
            <p className="text-[17px] font-bold text-ink">Nothing kept yet</p>
            <p className={`max-w-sm ${text.support}`}>
              Say <span className="font-semibold text-green-300">“Remember that…”</span> in Chat, or add it here.
            </p>
          </div>
        )}

        {state.items.length > 0 && shown.length === 0 && (
          <p className={`px-1 ${text.support}`}>{searching ? `Nothing here matches “${query.trim()}”.` : `No ${filter === "all" ? "memories" : typeView[filter].plural.toLowerCase()} yet.`}</p>
        )}

        {shown.length > 0 && (
          <ul className="-mx-2 flex flex-col gap-2.5 px-2 pb-3 lg:h-0 lg:grow lg:overflow-y-auto">
            {shown.map((item) => (
              <MemoryRow key={item.id} item={item} state={state} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export interface MemoryPlaceProps {
  readonly shown: boolean;
  readonly state: MemoryState;
  readonly howtos: HowTosState;
  readonly jobs: readonly Task[];
  readonly later: LaterState;
  readonly onApplied: () => void;
  readonly onOpenLink: (url: string) => void;
}

export function MemoryPlace({ shown, state, howtos, jobs, later, onApplied, onOpenLink }: MemoryPlaceProps) {
  const [view, setView] = useState<View>("know");

  return (
    <Place title="Memory" eyebrow="What I keep" icon="memory" width="full" fill={view !== "later"} scaled={view !== "howtos"} actions={<Tabs view={view} known={state.items.length} learned={howtos.howtos.length} kept={later.items.length} onView={setView} />}>
      {view === "know" && <Known state={state} />}
      <HowTos shown={shown && view === "howtos"} state={howtos} jobs={jobs} onApplied={onApplied} />
      {view === "later" && <ForLater state={later} onOpenLink={onOpenLink} />}
    </Place>
  );
}
