import type { Advisor, AdvisorAdd, AdvisorChange, AdvisorKind } from "@venom/contracts";
import { useEffect, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { button, field, mark, text } from "../ui.ts";
import type { AdvisorsState } from "../use-advisors.ts";
import { Icon, type IconName } from "./Icon.tsx";
import { Trouble } from "./Trouble.tsx";

const kindIcon: Record<AdvisorKind, IconName> = { app: "app", site: "globe" };

const kindWords: Record<AdvisorKind, string> = { site: "A website in my browser", app: "An app on this computer" };

const defaultBrowser = "my default browser";

const principles: readonly { readonly icon: IconName; readonly title: string; readonly detail: string }[] = [
  { icon: "chip", title: "Thinks first", detail: "VENOM always tries its own ways before it asks anyone" },
  { icon: "chat", title: "Asks like you would", detail: "It opens your own Claude, ChatGPT or Google, types the question and reads the answer" },
  { icon: "shield", title: "Checks the advice", detail: "Every answer is tested on your computer before it is trusted" },
];

function monogram(name: string): string {
  const words = name.split(" ").filter((word) => /\p{L}/u.test(word));
  return words.slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("") || "AI";
}

function whereWords(advisor: Pick<Advisor, "kind" | "where" | "browser">): string {
  return advisor.kind === "app" ? `${advisor.where} app on this computer` : `${advisor.where} in ${advisor.browser ?? defaultBrowser}`;
}

function Face({ kind, name, first }: { readonly kind: AdvisorKind; readonly name: string; readonly first: boolean }) {
  return (
    <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[15px] ${first ? "tile-green" : "glass text-ink"}`}>
      <span className="relative grid place-items-center">
        <span className="font-mono text-[16px] font-bold tracking-[0.04em]">{monogram(name)}</span>
        <span className="absolute -right-4 -bottom-4 grid h-5 w-5 place-items-center rounded-full bg-base text-green-300 shadow-[0_0_0_1px_rgba(77,255,138,0.45)]">
          <Icon name={kindIcon[kind]} className="h-3 w-3" />
        </span>
      </span>
    </span>
  );
}

function Switch({ on, label, onFlip }: { readonly on: boolean; readonly label: string; readonly onFlip: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onFlip} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ease-ui ${on ? "pill-on" : "well"}`}>
      <span className={`absolute top-1 h-5 w-5 rounded-full transition-[left,background-color] duration-200 ease-ui ${on ? "left-6 bg-white shadow-[0_0_10px_rgba(77,255,138,0.9)]" : "left-1 bg-ink-muted"}`} />
    </button>
  );
}

function Helped({ asked, helped }: { readonly asked: number; readonly helped: number }) {
  const share = asked === 0 ? 0 : helped / asked;
  const length = 2 * Math.PI * 15;
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="fill-none stroke-white/[0.08] light:stroke-green-900/10" strokeWidth="4" />
        <circle cx="18" cy="18" r="15" className="fill-none stroke-green-400 drop-shadow-[0_0_4px_rgba(77,255,138,0.8)]" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${share * length} ${length}`} />
      </svg>
      <span className="flex flex-col leading-tight">
        <span className="tabular text-[14px] font-bold text-ink">{asked === 0 ? "Not asked yet" : `Helped ${helped} of ${asked}`}</span>
        <span className="text-[12px] text-ink-muted">{asked === 0 ? "Ready when needed" : "times VENOM asked"}</span>
      </span>
    </span>
  );
}

interface RowProps {
  readonly advisor: Advisor;
  readonly last: boolean;
  readonly busy: boolean;
  readonly onPlace: (place: number) => void;
  readonly onToggle: () => void;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
  readonly onDrop: (event: DragEvent) => void;
}

function AdvisorRow({ advisor, last, busy, onPlace, onToggle, onEdit, onRemove, onDrop }: RowProps) {
  const [over, setOver] = useState(false);
  const first = advisor.place === 1 && advisor.on;
  return (
    <li
      className="relative flex animate-rise items-stretch gap-4"
      draggable={!busy}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/venom-advisor", advisor.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        onDrop(event);
      }}
    >
      <div className="relative flex w-10 shrink-0 flex-col items-center">
        <span className={`relative z-[1] grid h-10 w-10 place-items-center rounded-full font-mono text-[15px] font-bold ${advisor.on ? "glossy" : "glass text-ink-muted"}`}>{advisor.place}</span>
        {!last && <span className="absolute top-10 bottom-[-16px] w-[2px] bg-linear-to-b from-green-400/80 to-green-400/10 shadow-[0_0_8px_rgba(77,255,138,0.6)]" />}
      </div>
      <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-4 rounded-[20px] p-4 transition-[transform,opacity,box-shadow] duration-300 ease-ui hover:-translate-y-0.5 ${first ? "glass-glow" : "glass"} ${advisor.on ? "" : "opacity-60"} ${over ? "ring-2 ring-green-400/70" : ""}`}>
        <span className="grid h-9 w-6 shrink-0 cursor-grab place-items-center text-ink-faint" aria-hidden="true">
          <Icon name="grid" className="h-4 w-4" />
        </span>
        <Face kind={advisor.kind} name={advisor.name} first={first} />
        <div className="flex min-w-[180px] flex-1 flex-col gap-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[17px] font-bold text-ink">{advisor.name}</span>
            {first && <span className={mark.tag}>Asked first</span>}
          </span>
          <span className="truncate text-[13.5px] text-ink-muted">{whereWords(advisor)}</span>
          <span className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${advisor.on ? "text-green-300" : "text-ink-muted"}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {advisor.on ? "Attached" : "Paused"}
          </span>
        </div>
        <Helped asked={advisor.asked} helped={advisor.helped} />
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" className={button.icon} aria-label={`Move ${advisor.name} up`} disabled={busy || advisor.place === 1} onClick={() => onPlace(advisor.place - 1)}>
            <Icon name="chevron" className="h-4 w-4 rotate-180" />
          </button>
          <button type="button" className={button.icon} aria-label={`Move ${advisor.name} down`} disabled={busy || last} onClick={() => onPlace(advisor.place + 1)}>
            <Icon name="chevron" className="h-4 w-4" />
          </button>
          <Switch on={advisor.on} label={`${advisor.on ? "Pause" : "Use"} ${advisor.name}`} onFlip={onToggle} />
          <button type="button" className={button.icon} aria-label={`Edit ${advisor.name}`} disabled={busy} onClick={onEdit}>
            <Icon name="pencil" className="h-4 w-4" />
          </button>
          <button type="button" className={button.icon} aria-label={`Remove ${advisor.name}`} disabled={busy} onClick={onRemove}>
            <Icon name="trash" className="h-4 w-4" />
          </button>
        </div>
      </div>
    </li>
  );
}

interface AttachProps {
  readonly editing: Advisor | null;
  readonly busy: boolean;
  readonly failure: string | null;
  readonly onAttach: (advisor: AdvisorAdd) => void;
  readonly onClose: () => void;
}

function AttachAdvisor({ editing, busy, failure, onAttach, onClose }: AttachProps) {
  const [name, setName] = useState(editing?.name ?? "");
  const [kind, setKind] = useState<AdvisorKind>(editing?.kind ?? "site");
  const [where, setWhere] = useState(editing?.where ?? "");
  const [browser, setBrowser] = useState(editing?.browser ?? "");
  const [tried, setTried] = useState(false);
  const ready = name.trim().length > 0 && where.trim().length > 0 && !busy;
  const attach = () => onAttach({ name: name.trim(), kind, where: where.trim(), browser: kind === "site" ? browser.trim() || defaultBrowser : null });
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 p-6 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Attach an advisor">
      <form
        className="glass-strong flex w-full max-w-[640px] animate-rise flex-col gap-4 rounded-overlay p-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) {
            setTried(true);
            attach();
          }
        }}
      >
        <div className="flex items-center gap-3">
          <span className="tile-green grid h-11 w-11 place-items-center rounded-[14px]">
            <Icon name="compass" className="h-[22px] w-[22px]" />
          </span>
          <div className="flex flex-col">
            <span className={`${text.eyebrow} text-[10px] tracking-[0.18em]`}>{editing === null ? "New advisor" : "Edit advisor"}</span>
            <span className={text.section}>{editing === null ? "Which helper of yours can VENOM ask?" : `Change ${editing.name}`}</span>
          </div>
          <button type="button" className={`${button.icon} ml-auto`} aria-label="Close" onClick={onClose}>
            <Icon name="cross" className="h-4 w-4" />
          </button>
        </div>
        <input className={field.text} placeholder="Give it a name, for example My Claude" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} autoFocus />
        <div role="radiogroup" aria-label="Where it lives" className="panel grid grid-cols-2 gap-1 rounded-[18px] p-1.5">
          {(["site", "app"] as const).map((option) => (
            <button key={option} type="button" role="radio" aria-checked={kind === option} onClick={() => setKind(option)} className={`flex h-11 items-center justify-center gap-2 rounded-[14px] text-[14.5px] font-semibold transition-colors duration-200 ease-ui ${kind === option ? "pill-on" : "text-ink-muted hover:text-ink"}`}>
              <Icon name={kindIcon[option]} className="h-4 w-4" />
              {kindWords[option]}
            </button>
          ))}
        </div>
        <input className={field.text} placeholder={kind === "site" ? "Its address, for example claude.ai or google.com" : "The app's name, for example Claude or ChatGPT"} value={where} maxLength={200} onChange={(event) => setWhere(event.target.value)} />
        {kind === "site" && <input className={field.text} placeholder="Which browser and profile, for example Chrome, profile Slasher (leave empty for your default)" value={browser} maxLength={60} onChange={(event) => setBrowser(event.target.value)} />}
        {tried && failure !== null && !busy && <Trouble reason={failure} />}
        <div className="flex items-center gap-3">
          <span className={`${field.hint} flex-1`}>VENOM uses your own account in it, so asking costs nothing extra.</span>
          <button type="submit" className={button.primary} disabled={!ready}>
            <Icon name="check" className="h-4 w-4" />
            {editing === null ? (busy ? "Attaching" : "Attach") : busy ? "Saving" : "Save"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export function AdvisorsPanel({ state }: { readonly state: AdvisorsState }) {
  const { advisors, busy, failure, checking, add, change, remove, reload } = state;
  useEffect(() => {
    void reload();
  }, [reload]);
  const [attaching, setAttaching] = useState(false);
  const [editing, setEditing] = useState<Advisor | null>(null);
  const open = attaching || editing !== null;
  const close = () => {
    setAttaching(false);
    setEditing(null);
  };
  const save = (advisor: AdvisorAdd) => {
    const changed: AdvisorChange = { name: advisor.name, kind: advisor.kind, where: advisor.where, browser: advisor.browser };
    void (editing === null ? add(advisor) : change(editing.id, changed)).then((done) => done && close());
  };
  const calls = advisors.reduce((sum, advisor) => sum + advisor.asked, 0);
  const helped = advisors.reduce((sum, advisor) => sum + advisor.helped, 0);
  const dropOn = (place: number) => (event: DragEvent) => {
    event.preventDefault();
    const moved = event.dataTransfer.getData("text/venom-advisor");
    if (moved.length > 0 && advisors.some((advisor) => advisor.id === moved && advisor.place !== place)) {
      void change(moved, { place });
    }
  };
  return (
    <section aria-label="Advisors" className="panel relative flex flex-col gap-5 overflow-hidden rounded-panel p-5">
      <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-green-400/10 blur-3xl" />
      <div className="relative flex flex-wrap items-center gap-4">
        <span className="tile-green grid h-12 w-12 place-items-center rounded-[15px]">
          <Icon name="compass" className="h-6 w-6" />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className={`${text.eyebrow} text-[10px] tracking-[0.18em]`}>Scouts</span>
          <h3 className="text-[22px] leading-tight font-bold text-ink">Advisors</h3>
        </div>
        <div className="glass ml-2 hidden items-center gap-4 rounded-[14px] px-4 py-2 md:flex">
          <span className="flex flex-col leading-tight">
            <span className="tabular neon-text text-[20px] font-extrabold text-green-300 light:text-green-200">{advisors.filter((advisor) => advisor.on).length}</span>
            <span className="text-[11.5px] text-ink-muted">ready</span>
          </span>
          <span className="h-8 w-px bg-line" />
          <span className="flex flex-col leading-tight">
            <span className="tabular text-[20px] font-extrabold text-ink">{calls}</span>
            <span className="text-[11.5px] text-ink-muted">asked</span>
          </span>
          <span className="h-8 w-px bg-line" />
          <span className="flex flex-col leading-tight">
            <span className="tabular text-[20px] font-extrabold text-ink">{helped}</span>
            <span className="text-[11.5px] text-ink-muted">helped</span>
          </span>
        </div>
        <button type="button" className={`${button.primary} ml-auto`} onClick={() => setAttaching(true)}>
          <Icon name="plus" className="h-4 w-4" />
          Attach advisor
        </button>
      </div>
      <ul className="relative grid grid-cols-1 gap-3 md:grid-cols-3">
        {principles.map((principle) => (
          <li key={principle.title} className="glass-thin flex items-start gap-3 rounded-[16px] p-3.5">
            <Icon name={principle.icon} className="mt-0.5 h-5 w-5 shrink-0 text-green-400" />
            <span className="flex flex-col gap-0.5">
              <span className="text-[14.5px] font-bold text-ink">{principle.title}</span>
              <span className="text-[13px] leading-snug text-ink-muted">{principle.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {failure !== null && !open && <Trouble reason={failure} />}
      {checking !== null && failure === null && (
        <p className="glass-thin flex items-center gap-2.5 rounded-[14px] px-4 py-3 text-[14px] text-ink">
          <Icon name="eye" className="h-4 w-4 shrink-0 text-green-400" />
          VENOM is opening {checking} to check you are signed in. The result shows in Chat.
        </p>
      )}
      {advisors.length === 0 ? (
        <div className="glass flex flex-col items-center gap-3 rounded-[20px] px-6 py-10 text-center">
          <Icon name="compass" className="h-8 w-8 text-green-400" />
          <span className={text.section}>No advisors yet</span>
          <span className={text.support}>VENOM works on its own. Attach your own Claude, ChatGPT, Google or any helper, and it can ask them when a job needs more.</span>
        </div>
      ) : (
        <ol className="relative flex flex-col gap-4" aria-label="Advisors in the order VENOM asks them">
          {advisors.map((advisor, index) => (
            <AdvisorRow
              key={advisor.id}
              advisor={advisor}
              last={index === advisors.length - 1}
              busy={busy}
              onPlace={(place) => void change(advisor.id, { place })}
              onToggle={() => void change(advisor.id, { on: !advisor.on })}
              onEdit={() => setEditing(advisor)}
              onRemove={() => void remove(advisor.id)}
              onDrop={dropOn(advisor.place)}
            />
          ))}
        </ol>
      )}
      {open && <AttachAdvisor key={editing?.id ?? "new"} editing={editing} busy={busy} failure={failure} onClose={close} onAttach={save} />}
    </section>
  );
}
