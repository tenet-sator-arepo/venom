import type { Device, Task, TaskMove, Thumbnail } from "@venom/contracts";
import { useEffect } from "react";
import { deviceInUse, workers, type LiveScreen } from "../live-screen.ts";
import type { RemoteControl } from "../remote.ts";
import { isOpen } from "../tasks-state.ts";
import { button, mark, text } from "../ui.ts";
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
    return { label: "Locked", dot: "bg-status-wait shadow-[0_0_8px_1px_rgba(255,201,60,0.8)]", tone: "text-status-wait" };
  }
  return { label: "Awake", dot: "led", tone: "text-green-400 light:text-green-200" };
}

function InUse({ device, self, onDevices }: { readonly device: Device; readonly self: boolean; readonly onDevices: () => void }) {
  const state = stateWords(device);
  return (
    <div className="glass flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-[18px] py-2.5 pr-2.5 pl-3">
      <span className="tile-green grid h-10 w-10 shrink-0 place-items-center rounded-[12px]">
        <Icon name="laptop" className="h-5 w-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[16px] font-bold text-ink">{device.name}</span>
          {self && <span className={mark.tag}>This device</span>}
        </span>
        <span className={`flex items-center gap-1.5 text-[13px] font-medium ${state.tone}`}>
          <span className={`${mark.dot} ${state.dot}`} />
          {state.label}
          <span className="hidden text-ink-muted sm:inline">· VENOM works here</span>
        </span>
      </div>
      <button type="button" className={button.compact} onClick={onDevices}>
        <Icon name="devices" className="h-4 w-4" />
        Change device
      </button>
    </div>
  );
}

function Choose({ devices, deviceId, using, onUse }: { readonly devices: readonly Device[]; readonly deviceId: string; readonly using: string | null; readonly onUse: (deviceId: string) => void }) {
  const choices = workers(devices);
  return (
    <div className="panel flex flex-col gap-5 rounded-panel p-5 sm:p-6">
      <div className="flex items-start gap-3.5">
        <span className="tile-green grid h-12 w-12 shrink-0 place-items-center rounded-[14px]">
          <Icon name="screen" className="h-6 w-6" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-[18px] font-bold text-ink">Choose the device VENOM works on</p>
          <p className={text.support}>It stays on Screen, live, and every job goes there. You can change it any time in Devices.</p>
        </div>
      </div>
      {choices.length === 0 ? (
        <p className={`glass rounded-2xl px-4 py-3 ${text.support}`}>Start VENOM on one of your computers to see it here.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {choices.map((device) => {
            const online = device.status === "active";
            return (
              <li key={device.id} className="glass flex items-center justify-between gap-3 rounded-[18px] py-2.5 pr-2.5 pl-3">
                <span className="flex min-w-0 items-center gap-3">
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[12px] ${online ? "tile-green" : "glass text-ink-muted"}`}>
                    <Icon name="laptop" className="h-5 w-5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[15.5px] font-bold text-ink">{device.name}</span>
                      {device.id === deviceId && <span className={mark.tag}>This device</span>}
                    </span>
                    <span className={`flex items-center gap-1.5 text-[13px] ${online ? "text-green-400 light:text-green-200" : "text-ink-muted"}`}>
                      <span className={`${mark.dot} ${online ? "led" : "bg-status-idle"}`} />
                      {online ? "Online" : "Asleep or off"}
                    </span>
                  </span>
                </span>
                <button type="button" className={button.gateApprove} disabled={using !== null} onClick={() => onUse(device.id)}>
                  <Icon name="bolt" className="h-4 w-4" />
                  {using === device.id ? (
                    "Choosing…"
                  ) : (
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
    <div className="panel relative grid aspect-video max-h-[62vh] w-full place-items-center overflow-hidden rounded-panel px-6 text-center">
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_60%,rgba(34,229,95,0.14),transparent_62%)]" />
      <div className="relative flex max-w-md flex-col items-center gap-3">
        <span className="tile-green grid h-16 w-16 place-items-center rounded-[18px]">
          <Icon name={watched ? "eye" : "screen"} className="h-8 w-8" />
        </span>
        <p className="text-[19px] font-bold text-ink">VENOM works right here, on {device.name}</p>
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
    return (
      <img
        src={`data:image/jpeg;base64,${picture}`}
        alt={`What VENOM sees on ${name}`}
        className="block h-auto w-full rounded-panel bg-[#030806] shadow-[0_0_0_1.5px_rgba(45,240,106,0.6),0_0_26px_-8px_rgba(34,229,95,0.6)]"
      />
    );
  }
  return (
    <div className="panel grid aspect-video max-h-[62vh] w-full place-items-center rounded-panel px-6 text-center">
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
      {chosen !== null && (
        <div className="mx-auto w-full max-w-[min(1040px,calc((100dvh-420px)*1.7778))]">
          <InUse device={chosen} self={here} onDevices={onDevices} />
        </div>
      )}
      <div className="mx-auto flex w-full max-w-[min(1040px,calc((100dvh-420px)*1.7778))] min-w-0 flex-col gap-3">{stage()}</div>
    </Place>
  );
}
