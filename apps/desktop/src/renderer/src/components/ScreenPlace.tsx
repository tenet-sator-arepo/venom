import type { Device, Task, TaskMove, Thumbnail } from "@venom/contracts";
import { useEffect } from "react";
import { deviceInUse, workers, type LiveScreen } from "../live-screen.ts";
import type { RemoteControl } from "../remote.ts";
import { isOpen } from "../tasks-state.ts";
import { button, mark, surface, text } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { LiveStage } from "./LiveStage.tsx";
import { Place } from "./Place.tsx";

export interface ScreenPlaceProps {
  readonly task: Task | null;
  readonly moves: readonly TaskMove[];
  readonly loaded: boolean;
  readonly picture: Thumbnail | null;
  readonly deviceId: string;
  readonly devices: readonly Device[];
  readonly live: LiveScreen<MediaStream>;
  readonly remote: RemoteControl;
  readonly watched: boolean;
  readonly using: string | null;
  readonly onUse: (deviceId: string) => void;
  readonly onDevices: () => void;
  readonly onLoad: (taskId: string) => void;
}

function stateWords(device: Device): { readonly label: string; readonly dot: string; readonly tone: string } {
  if (device.status !== "active") {
    return { label: "Asleep or off", dot: "bg-status-idle", tone: "text-ink-muted" };
  }
  if (device.locked) {
    return { label: "Locked", dot: "bg-status-wait", tone: "text-status-wait" };
  }
  return { label: "Awake", dot: "bg-green-400 shadow-[0_0_8px_2px_rgba(31,242,92,0.7)]", tone: "text-green-300" };
}

function InUse({ device, self, onDevices }: { readonly device: Device; readonly self: boolean; readonly onDevices: () => void }) {
  const state = stateWords(device);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className={`flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 ${text.detail}`}>
        <span className="hud inline-flex items-center gap-1.5 rounded-full bg-green-400/15 px-2.5 py-1 text-[9.5px] text-green-300 shadow-[0_0_0_1px_rgba(77,255,124,0.5)]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-400" />
          In use
        </span>
        <span className="truncate text-sm font-medium text-ink">{device.name}</span>
        {self && <span className={mark.tag}>This device</span>}
        <span className={`flex items-center gap-1.5 ${state.tone}`}>
          <span className={`${mark.dot} ${state.dot}`} />
          {state.label}
        </span>
      </div>
      <button type="button" className={button.mini} onClick={onDevices}>
        <Icon name="devices" className="h-3 w-3" />
        Change device
      </button>
    </div>
  );
}

function Choose({ devices, deviceId, using, onUse }: { readonly devices: readonly Device[]; readonly deviceId: string; readonly using: string | null; readonly onUse: (deviceId: string) => void }) {
  const choices = workers(devices);
  return (
    <div className={`flex flex-col gap-4 p-5 ${surface.cardActive}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-400/10">
          <Icon name="screen" className="h-5 w-5 text-green-300" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium text-ink">Choose the device VENOM works on</p>
          <p className={text.support}>It stays on Screen, live, and every job goes there. You can change it any time in Devices.</p>
        </div>
      </div>
      {choices.length === 0 ? (
        <p className={text.support}>Start VENOM on one of your computers to see it here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {choices.map((device) => {
            const online = device.status === "active";
            return (
              <li key={device.id} className="flex items-center justify-between gap-3 rounded-control border border-line bg-black/20 px-3.5 py-2.5">
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={`${mark.dot} ${online ? "bg-green-400" : "bg-status-idle"}`} />
                  <span className="truncate text-sm text-ink">{device.name}</span>
                  {device.id === deviceId && <span className={mark.tag}>This device</span>}
                </span>
                <button type="button" className={button.compact} disabled={using !== null} onClick={() => onUse(device.id)}>
                  <Icon name="bolt" className="h-3.5 w-3.5" />
                  {using === device.id ? "Choosing…" : (
                    <>
                      <span className="sm:hidden">Use</span>
                      <span className="hidden sm:inline">Use this device</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Here({ device, watched }: { readonly device: Device; readonly watched: boolean }) {
  return (
    <div className={`grid aspect-video place-items-center px-6 text-center ${surface.card}`}>
      <div className="flex max-w-md flex-col items-center gap-3">
        <span className="grid h-14 w-14 place-items-center rounded-full border border-green-400/35 bg-green-400/10 shadow-mark">
          <Icon name={watched ? "eye" : "screen"} className="h-6 w-6 text-green-300" />
        </span>
        <p className="font-medium text-ink">VENOM works right here, on {device.name}</p>
        <p className={text.support}>
          {watched
            ? "Someone is watching this screen live from another device."
            : "VENOM keeps this computer awake while it is in use. Open Screen on your phone to watch it live from anywhere."}
        </p>
      </div>
    </div>
  );
}

function Picture({ picture, open, name }: { readonly picture: Thumbnail | null; readonly open: boolean; readonly name: string }) {
  if (picture !== null) {
    return <img src={`data:image/jpeg;base64,${picture}`} alt={`What VENOM sees on ${name}`} className="block h-auto w-full rounded-overlay border border-line bg-sunken" />;
  }
  return (
    <div className={`grid aspect-video place-items-center px-6 text-center ${surface.card}`}>
      <p className={text.support}>{open ? "Waiting for the first picture of the screen." : "No picture of this job is kept."}</p>
    </div>
  );
}

export function ScreenPlace({ task, moves, loaded, picture, deviceId, devices, live, remote, watched, using, onUse, onDevices, onLoad }: ScreenPlaceProps) {
  const taskId = task?.id ?? null;
  const open = task !== null && isOpen(task);
  const chosen = deviceInUse(devices);
  const here = chosen !== null && chosen.id === deviceId;
  const elsewhere = open && task.target_device_id !== null && task.target_device_id !== chosen?.id;
  const watchingJob = open && live.watching !== null && live.watching.id === task.target_device_id;

  useEffect(() => {
    if (taskId !== null && !loaded) {
      onLoad(taskId);
    }
  }, [taskId, loaded, onLoad]);

  function stage() {
    if (chosen === null) {
      return elsewhere ? <Picture picture={picture} open={open} name={devices.find((device) => device.id === task?.target_device_id)?.name ?? "the computer"} /> : <Choose devices={devices} deviceId={deviceId} using={using} onUse={onUse} />;
    }
    if (here) {
      return <Here device={chosen} watched={watched} />;
    }
    return <LiveStage device={live.watching} phase={live.phase} stream={live.stream} quality={live.quality} move={watchingJob ? (moves.at(-1) ?? null) : null} remote={remote} onRetry={live.retry} />;
  }

  return (
    <Place title="Screen" eyebrow="Live view" icon="screen" width="wide" scaled={false}>
      {chosen !== null && <InUse device={chosen} self={here} onDevices={onDevices} />}
      <div className="flex min-w-0 flex-col gap-3">{stage()}</div>
    </Place>
  );
}
