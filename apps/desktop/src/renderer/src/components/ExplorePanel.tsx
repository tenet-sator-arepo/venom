import { rowTone, searchesPerJob, shownRows, stateWords, tabs, type ExploreRow, type ExploreTab, type Tone } from "../explore-view.ts";
import { button } from "../ui.ts";
import { Icon, type IconName } from "./Icon.tsx";

export interface ExplorePanelProps {
  readonly rows: readonly ExploreRow[];
  readonly entry: string;
  readonly tab: ExploreTab;
  readonly web: boolean;
  readonly searches: number;
  readonly ready: boolean;
  readonly onEntry: (text: string) => void;
  readonly onExplore: () => void;
  readonly onTab: (tab: ExploreTab) => void;
  readonly onWeb: (on: boolean) => void;
  readonly onRemove: (id: string) => void;
}

const toneMark: Record<Tone, { readonly icon: IconName | null; readonly text: string }> = {
  video: { icon: "play", text: "" },
  page: { icon: null, text: "WWW" },
  folder: { icon: "folder", text: "" },
  file: { icon: "file", text: "" },
  venom: { icon: null, text: "AI" },
  skill: { icon: "sparkle", text: "" },
};

export function KindMark({ tone, size = "h-[38px] w-[38px]", round = false }: { readonly tone: Tone; readonly size?: string; readonly round?: boolean }) {
  const mark = toneMark[tone];
  return (
    <span className={`ux-kind tone-${tone} ${size} ${round ? "rounded-full" : ""} text-[11px]`} aria-hidden="true">
      {mark.icon === null ? mark.text : <Icon name={mark.icon} className="h-[45%] w-[45%]" />}
    </span>
  );
}

function Row({ row, onRemove }: { readonly row: ExploreRow; readonly onRemove: (id: string) => void }) {
  const tone = rowTone(row);
  const title = row.source?.title ?? row.entry;
  const detail = row.state === "trouble" ? (row.reason ?? "VENOM could not explore this.") : (row.source?.detail ?? row.entry);
  const tagTone = row.state === "trouble" ? "tone-folder" : row.state === "ready" ? "tone-venom" : row.state === "working" ? "tone-folder" : "";
  return (
    <li className={`ux-row tone-${tone} holo-rise ${row.state === "working" ? "ux-row-working" : ""}`}>
      <KindMark tone={tone} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-bold text-ink" title={title}>
          {title}
        </span>
        <span className={`truncate text-[12.5px] ${row.state === "trouble" ? "holo-gold" : "text-ink-muted"}`} title={detail}>
          {detail}
        </span>
        {row.state === "working" && (
          <span className="ux-bar mt-1.5" aria-hidden="true">
            <i />
          </span>
        )}
      </span>
      <span className={`ux-tag ${tagTone === "" ? "ux-tag-quiet" : tagTone}`}>{stateWords(row)}</span>
      <button type="button" aria-label={`Remove ${title}`} onClick={() => onRemove(row.id)} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-muted transition-colors hover:text-ink">
        <Icon name="cross" className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

export function ExplorePanel({ rows, entry, tab, web, searches, ready, onEntry, onExplore, onTab, onWeb, onRemove }: ExplorePanelProps) {
  const shown = shownRows(rows, tab);
  const busy = rows.some((row) => row.state === "working");
  const left = Math.max(0, searchesPerJob - searches);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13.5px] leading-snug text-ink-muted">Drop anything here: a folder, a file, a web page, a YouTube video or a course page. Or just say what to look for.</p>
      <div className="flex items-center gap-2 rounded-[18px] border-[1.5px] border-[var(--holo-ring)] bg-[var(--holo-field)] py-1.5 pr-1.5 pl-4 shadow-[0_0_0_4px_var(--holo-bloom)]">
        <label className="sr-only" htmlFor="job-explore">
          What VENOM should explore
        </label>
        <input
          id="job-explore"
          value={entry}
          onChange={(event) => onEntry(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              onExplore();
            }
          }}
          placeholder={ready ? "Paste a link, a path, or say what to look for…" : "Write the job first, then explore"}
          className="h-[42px] min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-muted"
        />
        <button type="button" disabled={!ready || entry.trim() === ""} onClick={onExplore} className={`${button.primary} h-[42px] shrink-0`}>
          <Icon name="compass" className="h-4 w-4" />
          Explore
        </button>
      </div>
      {rows.length > 0 && (
        <div className="ux-tabs self-start" role="tablist" aria-label="Show">
          {tabs.map((each) => (
            <button key={each.id} type="button" role="tab" aria-selected={tab === each.id} onClick={() => onTab(each.id)} className={`ux-tab ${tab === each.id ? "ux-tab-on" : ""}`}>
              {each.label}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="rounded-[14px] border-[1.5px] border-dashed border-[var(--holo-line)] px-4 py-5 text-center text-[13.5px] text-ink-muted">Nothing to explore yet. VENOM still reads every YouTube link you put in the job.</p>
      ) : (
        <ul className="flex max-h-[330px] flex-col gap-2 overflow-y-auto pr-1" aria-live="polite" aria-busy={busy}>
          {shown.map((row) => (
            <Row key={row.id} row={row} onRemove={onRemove} />
          ))}
          {shown.length === 0 && <li className="px-2 py-3 text-[13px] text-ink-muted">Nothing of this kind yet.</li>}
        </ul>
      )}
      <div className="flex items-center gap-3 border-t border-[var(--holo-line)] pt-3">
        <button type="button" role="switch" aria-checked={web} aria-label="Let VENOM search the web for more on its own" onClick={() => onWeb(!web)} className="ux-switch" />
        <span className="min-w-0 flex-1 text-[14px] text-ink">Let VENOM search the web when your words name no folder</span>
        <span className="shrink-0 font-mono text-[11px] text-ink-muted">{web ? `${left} of ${searchesPerJob} left` : "off"}</span>
      </div>
      <p className="flex gap-2 text-[12px] leading-normal text-ink-muted">
        <Icon name="shield" className="holo-neon h-4 w-4 shrink-0" />
        Seeing is not saving. VENOM reads on this computer and keeps only what the job needs. A web search costs about 0.01 to 0.02 USD, and each YouTube video it finds and watches about 0.015 USD for every 10 minutes.
      </p>
    </div>
  );
}
