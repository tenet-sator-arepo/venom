import { useState } from "react";
import { mark } from "../ui.ts";
import { SideSmoke } from "./Art.tsx";
import { Emblem, Gem } from "./Emblem.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export type PlaceName = "chat" | "screen" | "devices" | "memory" | "models";

export const placeNames: readonly PlaceName[] = ["chat", "screen", "devices", "memory", "models"];

const placeView: Record<PlaceName, { readonly label: string; readonly icon: IconName }> = {
  chat: { label: "Chat", icon: "home" },
  screen: { label: "Screen", icon: "screen" },
  devices: { label: "Devices", icon: "devices" },
  memory: { label: "Memory", icon: "memory" },
  models: { label: "Models", icon: "bolt" },
};

export interface SidebarSignals {
  readonly waiting: boolean;
  readonly working: boolean;
  readonly later: number;
}

export interface SidebarProps {
  readonly current: PlaceName;
  readonly signals: SidebarSignals;
  readonly engine: string | null;
  readonly online: boolean;
  readonly onChoose: (place: PlaceName) => void;
}

function spoken(place: PlaceName, signals: SidebarSignals): string {
  const label = placeView[place].label;
  if (place === "chat" && signals.waiting) {
    return `${label}, a question waits for you`;
  }
  const parts = [label];
  if (place === "screen" && signals.working) {
    parts.push("VENOM is working");
  }
  if (place === "memory" && signals.later > 0) {
    parts.push(`${signals.later} new for later`);
  }
  return parts.join(", ");
}

function Signal({ place, signals }: { readonly place: PlaceName; readonly signals: SidebarSignals }) {
  if (place === "chat" && signals.waiting) {
    return <span className={`${mark.dot} bg-status-wait shadow-[0_0_8px_1px_rgba(255,201,60,0.8)]`} aria-hidden="true" />;
  }
  if (place === "screen" && signals.working) {
    return <span className={`${mark.dot} led animate-pulse motion-reduce:animate-none`} aria-hidden="true" />;
  }
  return null;
}

const wideKey = "venom.sidebar";

function storedWide(): boolean {
  try {
    return window.localStorage.getItem(wideKey) === "wide";
  } catch {
    return false;
  }
}

function keepWide(wide: boolean): void {
  try {
    window.localStorage.setItem(wideKey, wide ? "wide" : "narrow");
  } catch {
    return;
  }
}

function Brand({ wide }: { readonly wide: boolean }) {
  return (
    <div className={`relative z-10 hidden items-center gap-2.5 px-1 pb-4 ${wide ? "min-[960px]:flex" : ""}`}>
      <Gem size={50} halo={0.6} blur={6} />
      <div className="flex flex-col">
        <span className="bg-linear-to-b from-[#8dffb4] via-[#22e55f] to-[#0fa743] bg-clip-text text-[25px] leading-none font-extrabold tracking-[0.02em] text-transparent drop-shadow-[0_0_10px_rgba(34,229,95,0.55)] light:from-ink light:via-ink light:to-ink light:drop-shadow-none">
          VENOM
        </span>
        <span className="hud mt-1.5 text-[9.5px] text-ink">Symbiote online</span>
      </div>
    </div>
  );
}

const card =
  "rounded-2xl bg-linear-to-b from-[rgba(22,34,26,0.92)] to-[rgba(6,12,8,0.96)] shadow-[0_0_0_1px_rgba(77,255,138,0.22),inset_0_1px_0_rgba(255,255,255,0.08),0_12px_24px_-12px_#000] light:from-[#ffffff] light:to-[#f6faf7] light:shadow-[0_0_0_1px_#e2ebe5,0_12px_22px_-14px_rgba(20,60,35,0.45),inset_0_1px_0_#fff]";

export function Sidebar({ current, signals, engine, online, onChoose }: SidebarProps) {
  const [wide, setWide] = useState(storedWide);

  function flip() {
    setWide((was) => {
      keepWide(!was);
      return !was;
    });
  }

  return (
    <nav
      aria-label="Places"
      className={`panel fixed inset-x-3 bottom-3 z-30 flex shrink-0 justify-around rounded-[22px] p-1.5 min-[960px]:relative min-[960px]:inset-auto min-[960px]:my-2.5 min-[960px]:ml-2.5 min-[960px]:flex-col min-[960px]:justify-start min-[960px]:gap-1.5 min-[960px]:overflow-hidden min-[960px]:rounded-panel min-[960px]:bg-[linear-gradient(180deg,rgba(10,20,14,0.95),rgba(2,6,4,0.98))] min-[960px]:px-2.5 min-[960px]:pt-4 min-[960px]:pb-3 min-[960px]:transition-[width] min-[960px]:duration-300 min-[960px]:ease-ui light:min-[960px]:bg-[linear-gradient(180deg,#fbfefc_0%,#eef9f2_55%,#d9f6e3_100%)] ${
        wide ? "min-[960px]:w-[228px]" : "min-[960px]:w-[74px]"
      }`}
    >
      <Brand wide={wide} />
      <div className={`relative z-10 hidden justify-center pb-4 ${wide ? "" : "min-[960px]:flex"}`}>
        <Gem size={40} halo={0.6} blur={5} />
      </div>
      {placeNames.map((place) => {
        const view = placeView[place];
        const chosen = place === current;
        return (
          <button
            key={place}
            type="button"
            onClick={() => onChoose(place)}
            aria-current={chosen ? "page" : undefined}
            aria-label={spoken(place, signals)}
            title={view.label}
            className={`group relative z-10 flex min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[11px] font-medium transition-[color,background-color,box-shadow,transform] duration-200 ease-ui min-[960px]:h-12 min-[960px]:flex-none min-[960px]:justify-center min-[960px]:py-0 ${
              wide ? "min-[960px]:flex-row min-[960px]:justify-start min-[960px]:gap-3.5 min-[960px]:px-3.5 min-[960px]:text-[15.5px]" : ""
            } ${chosen ? "pill-on font-bold" : "text-ink hover:bg-white/[0.05] active:scale-[0.98]"}`}
          >
            <span
              className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors duration-300 ${
                wide && !chosen
                  ? "light:min-[960px]:-ml-1.5 light:min-[960px]:h-9 light:min-[960px]:w-9 light:min-[960px]:bg-linear-to-b light:min-[960px]:from-[#ffffff] light:min-[960px]:to-[#eef3f0] light:min-[960px]:shadow-[0_6px_12px_-6px_rgba(20,60,35,0.35),inset_0_1px_0_#fff,0_0_0_1px_#e3ebe6]"
                  : ""
              }`}
            >
              <Icon name={view.icon} className="h-[21px] w-[21px] drop-shadow-[0_0_6px_rgba(255,255,255,0.15)] light:drop-shadow-none" />
              <span className={`absolute -top-0.5 -right-0.5 ${wide ? "min-[960px]:hidden" : ""}`}>
                <Signal place={place} signals={signals} />
              </span>
            </span>
            <span className={`truncate ${wide ? "min-[960px]:flex-1 min-[960px]:text-left" : "min-[960px]:hidden"}`}>{view.label}</span>
            <span className={`hidden ${wide ? "min-[960px]:inline-flex" : ""}`}>
              <Signal place={place} signals={signals} />
            </span>
            {place === "memory" && signals.later > 0 && (
              <span className={`${mark.badge} glossy absolute top-1 right-1 ${wide ? "min-[960px]:static" : ""}`} aria-hidden="true">
                {signals.later}
              </span>
            )}
            {!chosen && <Icon name="arrow" className={`hidden h-4 w-4 opacity-80 ${wide ? "min-[960px]:block" : ""}`} />}
          </button>
        );
      })}
      {wide && <SideSmoke className="absolute inset-x-[-12px] bottom-10 z-0 hidden h-[360px] w-[calc(100%+24px)] min-[960px]:block" />}
      {wide && (
        <div className="relative z-10 mt-auto hidden flex-col gap-2.5 pt-3 min-[960px]:flex">
          <button type="button" onClick={() => onChoose("models")} className={`group flex items-center gap-3 p-2.5 text-left transition-transform duration-300 ease-ui hover:-translate-y-0.5 ${card}`}>
            <Emblem size={40} alive={false} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[16px] font-bold text-ink">VENOM</span>
              <span className="flex min-w-0 items-center gap-1 text-[13px] text-ink-muted">
                <Icon name="bolt" className="h-3.5 w-3.5 shrink-0 text-green-400" />
                <span className="truncate">{engine ?? "AI companion"}</span>
              </span>
            </span>
            <Icon name="chevron" className="h-4 w-4 text-ink" />
          </button>
          <div className={`flex items-start gap-3 px-3.5 py-2.5 ${card}`}>
            <span className={`mt-1 h-[10px] w-[10px] shrink-0 rounded-full ${online ? "led" : "bg-status-wait shadow-[0_0_10px_rgba(255,201,60,0.8)]"}`} />
            <span className="flex flex-col">
              <span className="text-[14px] font-bold text-ink">{online ? "System Online" : "Reconnecting"}</span>
              <span className="text-[12px] text-ink-muted">{online ? "All systems operational" : "I keep trying by myself"}</span>
            </span>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={flip}
        aria-expanded={wide}
        aria-label={wide ? "Make the side bar small" : "Make the side bar big"}
        title={wide ? "Make it small" : "Make it big"}
        className={`glass relative z-10 hidden h-10 shrink-0 place-items-center rounded-full text-ink transition-colors duration-200 ease-ui hover:text-green-300 min-[960px]:grid ${wide ? "mt-2.5 w-full" : "mt-auto mx-auto w-10"}`}
      >
        <Icon name="arrow" className={`h-[18px] w-[18px] transition-transform duration-300 ease-ui ${wide ? "rotate-180" : ""}`} />
      </button>
    </nav>
  );
}
