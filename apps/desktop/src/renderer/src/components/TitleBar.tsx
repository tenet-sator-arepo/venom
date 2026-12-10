import { useEffect, useState } from "react";
import type { FrameBridge } from "../../../shared/bridge.ts";
import appIcon from "../../../../resources/icon.png";
import { Icon, type IconName } from "./Icon.tsx";

function Control({ icon, label, onClick, close = false }: { readonly icon: IconName; readonly label: string; readonly onClick: () => void; readonly close?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`group grid h-[30px] w-[30px] place-items-center rounded-full transition-[transform,color,box-shadow,filter] duration-200 ease-ui active:scale-90 ${close ? "glossy-red hover:brightness-110 hover:shadow-[inset_0_2px_2px_rgba(255,255,255,0.5),0_0_26px_-2px_rgba(240,58,58,1)]" : "glass text-ink hover:border-green-400/60 hover:text-green-300 hover:shadow-[0_0_16px_-4px_rgba(77,255,124,0.9)] light:hover:text-green-600"}`}
    >
      <Icon name={icon} className={`h-3.5 w-3.5 transition-transform duration-200 ${close ? "group-hover:rotate-90" : "group-hover:scale-110"}`} />
    </button>
  );
}

export function TitleBar({ frame, title }: { readonly frame: FrameBridge; readonly title: string }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    void frame.maximized().then((value) => active && setMaximized(value));
    const stop = frame.onMaximized(setMaximized);
    return () => {
      active = false;
      stop();
    };
  }, [frame]);

  return (
    <div
      onDoubleClick={(event) => event.target === event.currentTarget && frame.toggle()}
      className="drag relative z-40 flex h-11 shrink-0 items-center gap-2.5 border-b border-green-400/[0.16] bg-linear-to-b from-[#0c2515] to-[#06150c] pr-2 pl-3.5 shadow-[0_1px_0_rgba(77,255,124,0.08),0_8px_24px_-16px_rgba(34,229,95,0.6)] select-none light:border-[#dcebe2] light:from-[#ffffff] light:to-[#ffffff] light:shadow-[0_8px_20px_-18px_rgba(20,60,35,0.5)]"
    >
      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-linear-to-r from-transparent via-green-400/50 to-transparent light:via-green-500/30" />
      <img src={appIcon} alt="" draggable={false} className="pointer-events-none h-[22px] w-[22px] shrink-0 rounded-full" />
      <span className="pointer-events-none text-[13px] font-bold tracking-[0.22em] text-ink">{title}</span>
      <span className="flex-1" />
      <div className="flex items-center gap-2">
        <Control icon="dash" label="Minimize" onClick={() => frame.minimize()} />
        <Control icon={maximized ? "restore" : "maximize"} label={maximized ? "Restore" : "Maximize"} onClick={() => frame.toggle()} />
        <Control icon="cross" label="Close" onClick={() => frame.close()} close />
      </div>
    </div>
  );
}
