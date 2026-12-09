import type { Device } from "@venom/contracts";
import { useEffect, useRef, useState } from "react";
import { canWork } from "../live-screen.ts";
import { sinceWords } from "../move-words.ts";
import type { DevicesState } from "../use-devices.ts";
import { button, text } from "../ui.ts";
import { Emblem } from "./Emblem.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { Place } from "./Place.tsx";
import { Trouble } from "./Trouble.tsx";

const platformName: Record<Device["platform"], string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  ios: "iPhone",
  android_tv: "Android TV",
  tvos: "Apple TV",
  wear_os: "Wear OS",
  watchos: "Apple Watch",
};

const kindIcon: Record<Device["type"], IconName> = {
  computer: "laptop",
  phone: "phone",
  tv: "screen",
  watch: "pulse",
};

type Pulse = "working" | "awake" | "locked" | "away";

function pulseOf(device: Device): Pulse {
  if (device.status !== "active") {
    return "away";
  }
  if (device.locked) {
    return "locked";
  }
  return device.in_use ? "working" : "awake";
}

const pulseView: Record<Pulse, { readonly word: string; readonly dot: string; readonly tone: string; readonly line: string; readonly tag: string }> = {
  working: { word: "Awake", dot: "led", tone: "text-green-300", line: "#22e55f", tag: "text-green-300 bg-green-400/[0.12] shadow-[0_0_0_1px_rgba(77,255,138,0.45)]" },
  awake: { word: "Online", dot: "led", tone: "text-green-300", line: "#22e55f", tag: "text-green-300 bg-green-400/[0.12] shadow-[0_0_0_1px_rgba(77,255,138,0.45)]" },
  locked: { word: "Locked", dot: "bg-status-wait", tone: "text-status-wait", line: "#ffc93c", tag: "text-status-wait bg-status-wait/[0.12] shadow-[0_0_0_1px_rgba(255,201,60,0.5)]" },
  away: { word: "Asleep or off", dot: "bg-status-idle", tone: "text-ink-faint", line: "#7a877f", tag: "text-ink-muted glass" },
};

function shortName(name: string): string {
  return name.replace(/\s*\(.*\)\s*$/u, "");
}

function spot(index: number, count: number): { readonly x: number; readonly y: number } {
  const angle = Math.PI + (index * 2 * Math.PI) / Math.max(count, 1);
  return { x: 50 + Math.cos(angle) * 30, y: 50 + Math.sin(angle) * 34 };
}

function Tag({ className, children }: { readonly className: string; readonly children: React.ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 py-1 font-mono text-[10.5px] font-bold tracking-[0.12em] uppercase ${className}`}>{children}</span>;
}

function Network({ devices, currentId }: { readonly devices: readonly Device[]; readonly currentId: string }) {
  const online = devices.filter((device) => device.status === "active").length;
  const chosen = devices.find((device) => device.in_use) ?? null;

  return (
    <section aria-label="Your symbiote network" className="panel relative overflow-hidden rounded-panel">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(34,229,95,0.18),transparent_62%)]" />
      <div className="relative h-[230px] w-full sm:h-[290px]">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <ellipse cx="50" cy="50" rx="30" ry="34" fill="none" stroke="currentColor" className="text-line-strong" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray="2 5" />
          {devices.map((device, index) => {
            const { x, y } = spot(index, devices.length);
            const view = pulseView[pulseOf(device)];
            const live = device.status === "active";
            return (
              <g key={device.id}>
                <line
                  x1="50"
                  y1="50"
                  x2={x}
                  y2={y}
                  stroke={view.line}
                  strokeOpacity={live ? 0.85 : 0.4}
                  strokeWidth={device.in_use ? 3 : 1.6}
                  strokeDasharray={live ? undefined : "4 6"}
                  vectorEffect="non-scaling-stroke"
                  style={device.in_use ? { filter: "drop-shadow(0 0 4px #22e55f)" } : undefined}
                />
                {live && <line x1="50" y1="50" x2={x} y2={y} stroke="#c8ffd9" strokeWidth={device.in_use ? 2.4 : 1.4} vectorEffect="non-scaling-stroke" strokeDasharray="4 18" strokeLinecap="round" className="animate-pulse-line" />}
              </g>
            );
          })}
        </svg>
        <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
          <Emblem size={78} />
          <span className="hud text-[10px] text-green-300">VENOM cloud</span>
        </div>
        {devices.map((device, index) => {
          const { x, y } = spot(index, devices.length);
          const view = pulseView[pulseOf(device)];
          return (
            <div key={device.id} className="absolute flex w-[170px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 text-center" style={{ left: `${x}%`, top: `${y}%` }}>
              <span className={`relative grid place-items-center rounded-2xl ${device.in_use ? "tile-green h-[58px] w-[58px]" : "glass h-[50px] w-[50px] text-ink"} ${device.status === "active" ? "" : "opacity-60"}`}>
                <Icon name={kindIcon[device.type]} className={device.in_use ? "h-7 w-7" : "h-6 w-6"} />
                <span className={`absolute -top-1 -right-1 h-3 w-3 rounded-full ring-2 ring-base ${view.dot}`} />
              </span>
              <span className="max-w-full truncate text-[14.5px] font-bold text-ink">{shortName(device.name)}</span>
              <span className={`hud -mt-1 text-[9.5px] ${device.in_use ? "text-green-300" : "text-ink-muted"}`}>{device.in_use ? "In use" : device.id === currentId ? "This device" : view.word}</span>
            </div>
          );
        })}
      </div>
      <div className="relative grid grid-cols-[auto_auto_minmax(0,1fr)] border-t border-line">
        {[
          { label: "Bodies", value: String(devices.length), green: false },
          { label: "Online", value: String(online), green: false },
          { label: "In use", value: chosen === null ? "None" : shortName(chosen.name), green: chosen !== null },
        ].map((stat, index) => (
          <div key={stat.label} className={`flex min-w-0 flex-col gap-1 px-5 py-3.5 ${index > 0 ? "border-l border-line" : ""}`}>
            <span className="hud text-[10px] text-ink-muted">{stat.label}</span>
            <span className={`tabular truncate text-[20px] font-bold ${stat.green ? "neon-text text-green-300 light:text-green-200" : "text-ink"}`}>{stat.value}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function RemoveGate({ device, current, onCancel, onConfirm }: { readonly device: Device; readonly current: boolean; readonly onCancel: () => void; readonly onConfirm: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancel.current?.focus();
  }, []);

  return (
    <div role="alertdialog" aria-labelledby={`remove-${device.id}`} className="flex flex-col gap-3 border-t border-line-subtle pt-3">
      <p id={`remove-${device.id}`} className={text.support}>
        {current ? "Sign this computer out? Coming back needs your email, secret word and an emailed code." : `Remove ${shortName(device.name)}? It stops at once and needs your email, secret word and a code to rejoin.`}
      </p>
      <div className="flex gap-2">
        <button ref={cancel} type="button" onClick={onCancel} className={button.gateCancel}>
          Keep it
        </button>
        <button type="button" onClick={onConfirm} className={button.gateApprove}>
          <Icon name="warning" className="h-3.5 w-3.5 text-status-wait" />
          <span>{current ? "Sign out" : "Remove"}</span>
        </button>
      </div>
    </div>
  );
}

interface DeviceTileProps {
  readonly device: Device;
  readonly current: boolean;
  readonly using: boolean;
  readonly busy: boolean;
  readonly onRemove: () => Promise<boolean>;
  readonly onUse: () => void;
}

function DeviceTile({ device, current, using, busy, onRemove, onUse }: DeviceTileProps) {
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const view = pulseView[pulseOf(device)];
  const workable = canWork(device);

  async function confirm() {
    setRemoving(true);
    const removed = await onRemove();
    setRemoving(false);
    if (!removed) {
      setConfirming(false);
    }
  }

  return (
    <li className={`flex flex-col gap-3.5 rounded-[20px] p-4 ${device.in_use ? "glass-glow" : "glass"}`}>
      <div className="flex items-start gap-3.5">
        <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[14px] ${device.in_use ? "tile-green" : "glass text-ink"} ${device.status === "active" ? "" : "opacity-65"}`}>
          <Icon name={kindIcon[device.type]} className="h-6 w-6" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[16.5px] font-bold text-ink" title={device.name}>
            {device.name}
          </span>
          <span className="text-[13.5px] text-ink-muted">
            {platformName[device.platform]}
            {device.last_seen_at !== null && ` · seen ${sinceWords(device.last_seen_at, Date.now())}`}
          </span>
        </div>
        {device.in_use && (
          <Tag className="text-green-300 bg-green-400/[0.12] shadow-[0_0_0_1px_rgba(77,255,138,0.5),0_0_12px_-4px_rgba(34,229,95,0.9)]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
            In use
          </Tag>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Tag className={view.tag}>
          <span className={`h-1.5 w-1.5 rounded-full ${view.dot}`} />
          {view.word}
        </Tag>
        {current && <Tag className="glass text-ink-muted">This device</Tag>}
        {device.locked && (
          <Tag className="text-status-wait bg-status-wait/[0.12] shadow-[0_0_0_1px_rgba(255,201,60,0.5)]">
            <Icon name="lock" className="h-3 w-3" />
            Unlock to continue
          </Tag>
        )}
      </div>
      {confirming ? (
        <RemoveGate device={device} current={current} onCancel={() => setConfirming(false)} onConfirm={() => void confirm()} />
      ) : (
        <div className="flex items-center justify-between gap-2 border-t border-line pt-3.5">
          {workable && !device.in_use ? (
            <button type="button" onClick={onUse} disabled={busy} className={button.gateApprove}>
              <Icon name="bolt" className="h-4 w-4" />
              {using ? "Choosing…" : "Use this device"}
            </button>
          ) : (
            <span className="hud text-[10px] text-ink-muted">{device.in_use ? "VENOM works here" : "Watches and guides"}</span>
          )}
          <button type="button" onClick={() => setConfirming(true)} disabled={removing} className={button.destructive}>
            <Icon name={current ? "back" : "trash"} className="h-4 w-4" />
            {current ? "Sign out" : "Remove"}
          </button>
        </div>
      )}
    </li>
  );
}

export function DevicesPlace({ state }: { readonly state: DevicesState }) {
  const ordered = [...state.devices].sort((left, right) => Number(right.in_use) - Number(left.in_use) || Number(right.status === "active") - Number(left.status === "active"));

  return (
    <Place title="Devices" eyebrow="Symbiote network" icon="devices" count={state.devices.length} width="full">
      {state.failure !== null && <Trouble reason={state.failure} />}
      {state.devices.length > 0 && <Network devices={state.devices} currentId={state.currentId} />}
      <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        {ordered.map((device) => (
          <DeviceTile
            key={device.id}
            device={device}
            current={device.id === state.currentId}
            using={state.using === device.id}
            busy={state.using !== null}
            onRemove={() => state.remove(device.id)}
            onUse={() => void state.use(device.id)}
          />
        ))}
      </ul>
      <p className="flex items-center gap-2 px-1 text-[13.5px] text-ink-muted">
        <Icon name="plus" className="h-3.5 w-3.5 text-green-300" />
        To add a device, open VENOM on it and choose Attach this device.
      </p>
    </Place>
  );
}
