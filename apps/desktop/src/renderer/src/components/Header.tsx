import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ConnectionState, HaltView } from "../../../shared/bridge.ts";
import { useTheme } from "../use-theme.ts";
import { mark, text } from "../ui.ts";
import { AccountMenu, type AccountMenuProps } from "./AccountMenu.tsx";
import { Emblem } from "./Emblem.tsx";
import { HaltSwitch } from "./HaltSwitch.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const connectionView: Record<ConnectionState, { readonly label: string; readonly short: string; readonly icon: IconName; readonly dot: string; readonly tone: string }> = {
  online: { label: "Connected", short: "Online", icon: "check", dot: "led", tone: "text-green-400 light:text-green-200" },
  connecting: { label: "Connecting", short: "Connecting", icon: "hourglass", dot: "bg-status-wait animate-pulse", tone: "text-status-wait" },
  offline: { label: "Ooh, lost the network. Reconnecting by myself", short: "Reconnecting", icon: "hourglass", dot: "bg-status-wait animate-pulse", tone: "text-status-wait" },
};

export function LogoMark({ size }: { readonly size: number }) {
  return <Emblem size={size} />;
}

export interface HeaderProps {
  readonly connection: ConnectionState;
  readonly deviceCount: number;
  readonly inUse: string | null;
  readonly menu: AccountMenuProps;
  readonly halt: HaltView;
  readonly waiting: number;
  readonly watchedBy: string | null;
  readonly controlledBy: string | null;
  readonly onStop: () => void;
  readonly onAsk: (text: string) => Promise<boolean>;
  readonly onWaiting: () => void;
}

const round =
  "relative grid h-11 w-11 sm:h-12 sm:w-12 shrink-0 place-items-center rounded-full glass text-ink transition-[transform,color] duration-200 ease-ui hover:text-green-300 active:scale-95";

function Ask({ onAsk, online }: { readonly onAsk: (text: string) => Promise<boolean>; readonly online: boolean }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        field.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const asked = draft.trim();
    if (asked.length === 0 || !online || sending) {
      return;
    }
    setSending(true);
    if (await onAsk(asked)) {
      setDraft("");
    }
    setSending(false);
  }

  return (
    <form onSubmit={(event) => void submit(event)} role="search" className="hidden min-w-0 flex-1 md:flex md:max-w-[670px]">
      <label className="glass group flex h-[50px] w-full items-center gap-3.5 rounded-full pr-2 pl-[18px] transition-[border-color,box-shadow] duration-200 ease-ui focus-within:border-green-400/60 focus-within:shadow-glow">
        <Icon name="search" className="h-[22px] w-[22px] shrink-0 text-ink transition-colors group-focus-within:text-green-300" />
        <span className="sr-only">Ask VENOM anything</span>
        <input
          ref={field}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Search or ask anything..."
          className="min-w-0 flex-1 bg-transparent text-[15.5px] text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none"
        />
        <kbd className="glass hidden items-center gap-2 rounded-[10px] px-2.5 py-1 font-mono text-[13px] text-ink lg:flex">
          Ctrl <span className="opacity-40">|</span> + K
        </kbd>
      </label>
    </form>
  );
}

function Controlled({ words }: { readonly words: string }) {
  return (
    <div role="status" title={words} className={`pill-on flex h-12 items-center gap-2 rounded-full px-4 ${text.detail}`}>
      <span className="relative grid h-4 w-4 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-green-400/50" />
        <Icon name="tap" className="relative h-4 w-4" />
      </span>
      <span className="hidden max-w-[240px] truncate text-[14px] font-semibold md:inline">{words}</span>
    </div>
  );
}

function Watched({ words, controlled }: { readonly words: string | null; readonly controlled: string | null }) {
  if (controlled !== null) {
    return <Controlled words={controlled} />;
  }
  if (words === null) {
    return null;
  }
  return (
    <div role="status" title={words} className="glass-glow flex h-12 items-center gap-2 rounded-full px-4 text-green-300">
      <Icon name="eye" className="h-4 w-4 animate-pulse" />
      <span className="hidden max-w-[200px] truncate text-[14px] font-medium md:inline">{words}</span>
    </div>
  );
}

export function Header({ connection, deviceCount, inUse, menu, halt, waiting, watchedBy, controlledBy, onStop, onAsk, onWaiting }: HeaderProps) {
  const view = connectionView[connection];
  const { theme, toggle } = useTheme();

  return (
    <header className="relative z-20 flex items-center gap-3 px-3 pt-4 pb-2 sm:gap-4 sm:pr-4 sm:pl-5 xl:pt-5 xl:pb-4">
      <div className="flex min-w-0 flex-1 items-center gap-2.5 md:flex-none min-[960px]:hidden">
        <Emblem size={44} />
        <div className="flex min-w-0 flex-col sm:hidden">
          <span className="text-[17px] leading-tight font-bold text-ink">VENOM</span>
          <span role="status" aria-live="polite" className={`flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold ${view.tone}`}>
            <span className={`${mark.dot} h-[7px] w-[7px] ${view.dot}`} />
            <span className="truncate">
              {view.short}
              {inUse !== null && ` · ${inUse.toUpperCase()}`}
            </span>
          </span>
        </div>
      </div>
      <div className="hidden min-w-0 flex-1 md:flex xl:pl-10">
        <Ask onAsk={onAsk} online={connection === "online"} />
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <Watched words={watchedBy} controlled={controlledBy} />
        <div role="status" aria-live="polite" title={view.label} className="glass hidden h-12 items-center gap-2.5 rounded-full px-[18px] text-[15px] text-ink sm:flex">
          <span className={`${mark.dot} h-[10px] w-[10px] ${view.dot}`} />
          <span className="hidden max-w-[240px] truncate font-bold lg:inline">{view.label}</span>
          {deviceCount > 0 && (
            <span className="hidden tabular-nums sm:inline">
              · {deviceCount} {deviceCount === 1 ? "device" : "devices"}
            </span>
          )}
        </div>
        <HaltSwitch view={halt} onStop={onStop} />
        <button type="button" onClick={onWaiting} className={`${round} hidden sm:grid`} aria-label={waiting > 0 ? `${waiting} things wait for you` : "Nothing waits for you"} title={waiting > 0 ? "Something waits for you" : "All quiet"}>
          <Icon name="bell" className="h-[22px] w-[22px]" />
          {waiting > 0 && <span className={`${mark.badge} glossy absolute -top-1 -right-1`}>{waiting}</span>}
        </button>
        <button type="button" onClick={toggle} className={round} aria-label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} title={theme === "dark" ? "Light theme" : "Dark theme"}>
          <Icon name={theme === "dark" ? "sun" : "moon"} className="h-[22px] w-[22px]" />
        </button>
        <AccountMenu {...menu} />
      </div>
    </header>
  );
}
