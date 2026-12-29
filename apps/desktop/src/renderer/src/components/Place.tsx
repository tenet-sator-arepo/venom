import type { ReactNode } from "react";
import { Swoosh } from "./Art.tsx";
import { Icon, type IconName } from "./Icon.tsx";

export interface PlaceProps {
  readonly title: string;
  readonly icon: IconName;
  readonly eyebrow?: string;
  readonly count?: number | undefined;
  readonly width?: "narrow" | "wide" | "full";
  readonly actions?: ReactNode;
  readonly scaled?: boolean;
  readonly fill?: boolean;
  readonly children: ReactNode;
}

const placeWidth = { narrow: "max-w-[880px]", wide: "max-w-[1240px]", full: "max-w-none" } as const;

export function Place({ title, icon, eyebrow = "VENOM", count, width = "narrow", actions, scaled = true, fill = false, children }: PlaceProps) {
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
      <div className={`flex w-full flex-col gap-4 pb-1 ${fill ? "min-h-full" : ""}`}>
        <header className="panel relative flex h-[64px] shrink-0 items-center gap-3.5 overflow-hidden rounded-panel px-4">
          <Swoosh className="absolute right-[-10px] bottom-[-6px] h-[42px] w-[400px]" />
          <span className="tile-green relative grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[13px]">
            <Icon name={icon} className="h-[21px] w-[21px]" />
          </span>
          <div className="relative flex min-w-0 flex-col">
            <span className="hud text-[10px] tracking-[0.18em] text-green-300">{eyebrow}</span>
            <h2 className="text-[21px] leading-tight font-bold text-ink">{title}</h2>
          </div>
          {count !== undefined && <span className="glass relative ml-1 rounded-[9px] px-2 py-0.5 font-mono text-[12px] text-ink">{count}</span>}
          {actions !== undefined && <div className="relative z-[1] ml-auto flex items-center gap-2.5">{actions}</div>}
        </header>
        <div className={`mx-auto flex w-full flex-col gap-4 ${fill ? "min-h-0 flex-1" : ""} ${placeWidth[width]} ${scaled ? "min-[960px]:[zoom:0.86]" : ""}`}>{children}</div>
      </div>
    </section>
  );
}
