import { rowTone, searchesPerJob, shownRows, stateWords, tabs, type ExploreRow, type ExploreTab, type Tone } from "../explore-view.ts";
import { ForgeField } from "./Forge.tsx";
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
    <>
      <ForgeField icon="compass" action="arrow" label="Explore" busy={busy} disabled={!ready || entry.trim() === ""} onAction={onExplore}>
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
          placeholder={ready ? "Link, folder, or words" : "Write the job first"}
          className="h-11 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-muted"
        />
      </ForgeField>
      {rows.length > 0 && (
        <div className="ux-tabs self-start" role="tablist" aria-label="Show">
          {tabs.map((each) => (
            <button key={each.id} type="button" role="tab" aria-selected={tab === each.id} onClick={() => onTab(each.id)} className={`ux-tab ${tab === each.id ? "ux-tab-on" : ""}`}>
              {each.label}
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <ul className="flex max-h-[320px] min-h-[76px] flex-1 @min-[1040px]:max-h-none flex-col gap-2 overflow-y-auto pr-1 [&>*]:shrink-0" aria-live="polite" aria-busy={busy}>
          {shown.map((row) => (
            <Row key={row.id} row={row} onRemove={onRemove} />
          ))}
          {shown.length === 0 && <li className="px-2 py-3 text-[13px] text-ink-muted">Nothing of this kind yet.</li>}
        </ul>
      )}
      <div className="flex shrink-0 items-center gap-3 px-1.5">
        <button type="button" role="switch" aria-checked={web} aria-label="Let VENOM search the web for more on its own" onClick={() => onWeb(!web)} className="ux-switch" />
        <span className="min-w-0 flex-1 text-[14px] text-ink">Search the web too</span>
        <span className="shrink-0 font-mono text-[11px] text-ink-muted">{web ? `${left} of ${searchesPerJob} left` : "off"}</span>
      </div>
    </>
  );
}
