import { useState, type CSSProperties } from "react";
import { VenomArt } from "./Art.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { Popup } from "./TaskFold.tsx";

export interface RailProps {
  readonly devicesOnline: number;
  readonly engine: string | null;
  readonly answersLeft: number | null;
  readonly memories: number;
  readonly working: boolean;
  readonly onQuick: (draft: string) => void;
}

const quick: readonly { readonly label: string; readonly icon: IconName; readonly tile: string; readonly shade: string; readonly draft: string }[] = [
  { label: "Search the web", icon: "globe", tile: "bg-linear-to-b from-[#5cb8ff] to-[#1665e0]", shade: "#1665e0", draft: "Search the web for " },
  { label: "Check the weather", icon: "sun", tile: "bg-linear-to-b from-[#ffe066] to-[#f0a400]", shade: "#f0a400", draft: "What's the weather today?" },
];

interface Idea {
  readonly icon: IconName;
  readonly draft: string;
}

const ideas: readonly { readonly title: string; readonly tile: string; readonly shade: string; readonly items: readonly Idea[] }[] = [
  {
    title: "On your computer",
    tile: "bg-linear-to-b from-[#7dffa8] to-[#13b94a]",
    shade: "#13b94a",
    items: [
      { icon: "app", draft: "Open Calculator" },
      { icon: "file", draft: "Open my Downloads folder" },
      { icon: "down", draft: "Download Git" },
      { icon: "down", draft: "Install Python" },
      { icon: "screen", draft: "Take a screenshot" },
    ],
  },
  {
    title: "On the web",
    tile: "bg-linear-to-b from-[#5cb8ff] to-[#1665e0]",
    shade: "#1665e0",
    items: [
      { icon: "search", draft: "Search the web for " },
      { icon: "sun", draft: "What's the weather today?" },
      { icon: "globe", draft: "Find the latest news about " },
    ],
  },
  {
    title: "Memory",
    tile: "bg-linear-to-b from-[#c3a6ff] to-[#7a3cf0]",
    shade: "#7a3cf0",
    items: [
      { icon: "memory", draft: "Remember that " },
      { icon: "hourglass", draft: "Keep it for later: " },
      { icon: "user", draft: "What do you know about me?" },
    ],
  },
  {
    title: "Ask VENOM",
    tile: "bg-linear-to-b from-[#ffe066] to-[#f0a400]",
    shade: "#f0a400",
    items: [{ icon: "sparkle", draft: "What can you do for me, buddy?" }],
  },
];

const row =
  "glass group flex h-[50px] w-full items-center gap-3 rounded-[14px] px-3 text-left transition-[transform,border-color,box-shadow] duration-300 ease-ui hover:-translate-y-px hover:border-green-400/50 hover:shadow-glow active:scale-[0.99]";

function Explore({ onPick, onClose }: { readonly onPick: (draft: string) => void; readonly onClose: () => void }) {
  return (
    <Popup title="Explore more" subtitle="Tap one and it lands in your message box. Change it if you like, then send." onClose={onClose}>
      <div className="flex flex-col gap-5">
        {ideas.map((group) => (
          <section key={group.title} aria-label={group.title} className="flex flex-col gap-2">
            <h4 className="flex items-center gap-2.5 text-[15px] font-bold text-ink">
              <span className={`tile h-3 w-3 rounded-full ${group.tile}`} style={{ "--tile-shade": group.shade } as CSSProperties} />
              {group.title}
            </h4>
            <ul className="grid gap-2 sm:grid-cols-2">
              {group.items.map((idea) => {
                const open = idea.draft.endsWith(" ");
                return (
                  <li key={idea.draft}>
                    <button type="button" onClick={() => onPick(idea.draft)} className={row}>
                      <span className={`tile grid h-[33px] w-[33px] shrink-0 place-items-center rounded-[10px] ${group.tile}`} style={{ "--tile-shade": group.shade } as CSSProperties}>
                        <Icon name={idea.icon} className="h-[17px] w-[17px]" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink">
                        {open ? idea.draft.trimEnd() : idea.draft}
                        {open && <span className="text-ink-muted"> …</span>}
                      </span>
                      <Icon name="arrow" className="h-4 w-4 shrink-0 text-ink transition-transform duration-300 group-hover:translate-x-0.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Popup>
  );
}

function Hero({ working }: { readonly working: boolean }) {
  return (
    <section aria-label="VENOM" className="panel h-[240px] shrink-0 overflow-hidden rounded-panel">
      <VenomArt working={working} className="rounded-panel" />
    </section>
  );
}

function QuickActions({ onQuick }: { readonly onQuick: (draft: string) => void }) {
  const [exploring, setExploring] = useState(false);
  return (
    <section aria-label="Quick actions" className="panel rounded-panel px-4 pt-4 pb-3.5">
      <h2 className="mb-3 flex items-center gap-2.5 text-[19px] font-bold text-ink">
        <Icon name="bolt" className="h-5 w-5 text-green-400 drop-shadow-[0_0_6px_rgba(34,229,95,0.7)]" />
        Quick Actions
      </h2>
      <ul className="flex flex-col gap-1.5">
        {quick.map((action) => (
          <li key={action.label}>
            <button
              type="button"
              onClick={() => onQuick(action.draft)}
              className={row}
            >
              <span className={`tile grid h-[33px] w-[33px] shrink-0 place-items-center rounded-[10px] ${action.tile}`} style={{ "--tile-shade": action.shade } as CSSProperties}>
                <Icon name={action.icon} className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[16.5px] font-medium text-ink">{action.label}</span>
              <Icon name="arrow" className="h-[17px] w-[17px] text-ink transition-transform duration-300 group-hover:translate-x-0.5" />
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => setExploring(true)} aria-haspopup="dialog" className={row}>
            <span className="tile grid h-[33px] w-[33px] shrink-0 place-items-center rounded-[10px] bg-linear-to-b from-[#c3a6ff] to-[#7a3cf0]" style={{ "--tile-shade": "#7a3cf0" } as CSSProperties}>
              <Icon name="grid" className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0 flex-1 truncate text-[16.5px] font-medium text-ink">Explore more</span>
            <Icon name="arrow" className="h-[17px] w-[17px] text-ink transition-transform duration-300 group-hover:translate-x-0.5" />
          </button>
        </li>
      </ul>
      {exploring && (
        <Explore
          onClose={() => setExploring(false)}
          onPick={(draft) => {
            setExploring(false);
            onQuick(draft);
          }}
        />
      )}
    </section>
  );
}

function Spark() {
  return (
    <svg viewBox="0 0 300 64" preserveAspectRatio="none" className="mt-1 h-14 w-full" aria-hidden="true">
      <defs>
        <linearGradient id="rail-spark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#22e55f" stopOpacity="0.45" />
          <stop offset="1" stopColor="#22e55f" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 46 C30 42 50 38 75 40 S120 30 150 36 S190 48 205 34 S225 6 240 8 S262 42 300 44 V64 H0Z" fill="url(#rail-spark)" />
      <path d="M0 46 C30 42 50 38 75 40 S120 30 150 36 S190 48 205 34 S225 6 240 8 S262 42 300 44" fill="none" stroke="#22e55f" strokeWidth="2.4" style={{ filter: "drop-shadow(0 0 5px #22e55f)" }} />
      <path d="M229 6 V62" stroke="#22e55f" strokeOpacity="0.5" />
    </svg>
  );
}

function Status({ devicesOnline, engine, answersLeft, memories }: Omit<RailProps, "onQuick" | "working">) {
  const rows: readonly { readonly icon: IconName; readonly label: string; readonly live: boolean }[] = [
    { icon: "devices", label: `${devicesOnline} ${devicesOnline === 1 ? "device" : "devices"} online`, live: devicesOnline > 0 },
    { icon: "bolt", label: engine === null ? "Model warming up" : answersLeft === null ? `${engine} ready` : `${engine} ready  ~ ${answersLeft} answers`, live: engine !== null },
    { icon: "chip", label: `Memory active · ${memories} kept`, live: true },
  ];
  return (
    <section aria-label="System status" className="panel flex min-h-0 flex-1 flex-col rounded-panel px-4 pt-4 pb-3.5">
      <h2 className="mb-2 flex items-center gap-2.5 text-[19px] font-bold text-ink">
        <Icon name="pulse" className="h-5 w-5 text-green-400 drop-shadow-[0_0_6px_rgba(34,229,95,0.7)]" />
        System Status
      </h2>
      <ul className="flex flex-col gap-2 px-0.5 py-0.5">
        {rows.map((row) => (
          <li key={row.icon} className="flex items-center gap-3 text-[16px] text-ink">
            <span className={`grid h-[29px] w-[29px] shrink-0 place-items-center rounded-[9px] ${row.live ? "tile-green" : "glass text-ink-faint"}`}>
              <Icon name={row.icon} className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1 truncate whitespace-pre">{row.label}</span>
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${row.live ? "led" : "bg-status-idle"}`} />
          </li>
        ))}
      </ul>
      <div className="mt-auto">
        <Spark />
        <p className="hud mt-1 flex items-center gap-2 border-t border-line pt-2.5 text-[11px] tracking-[0.2em] text-ink-muted">
          Live
          <span className="led h-2 w-2" />
          All systems nominal
        </p>
      </div>
    </section>
  );
}

export function Rail(props: RailProps) {
  return (
    <aside aria-label="VENOM at a glance" className="hidden w-[310px] shrink-0 flex-col gap-3 overflow-y-auto pb-1 xl:flex">
      <Hero working={props.working} />
      <QuickActions onQuick={props.onQuick} />
      <Status devicesOnline={props.devicesOnline} engine={props.engine} answersLeft={props.answersLeft} memories={props.memories} />
    </aside>
  );
}
