import { useEffect, useRef, useState } from "react";
import type { VenomBridge } from "../../../shared/bridge.ts";
import { button, field } from "../ui.ts";
import { allowMicrophone, chooseMicrophone, useChosenMicrophone, useMicrophoneAllowed } from "../voice/consent.ts";
import { takeSound } from "../voice/microphone.ts";
import { MutedError, troubleOf, troubleWords, type MicrophoneTrouble } from "../voice/trouble.ts";
import { Icon } from "./Icon.tsx";
import { Switch } from "./Switch.tsx";

const testMs = 8000;
const clear = 0.02;

type Test = { readonly kind: "idle" } | { readonly kind: "listening"; readonly level: number } | { readonly kind: "heard" } | { readonly kind: "quiet" } | { readonly kind: "trouble"; readonly trouble: MicrophoneTrouble; readonly detail: string };

export function MicrophoneRow({ bridge }: { readonly bridge: VenomBridge }) {
  const allowed = useMicrophoneAllowed();
  const chosen = useChosenMicrophone();
  const [microphones, setMicrophones] = useState<readonly MediaDeviceInfo[]>([]);
  const [test, setTest] = useState<Test>({ kind: "idle" });
  const finish = useRef<(() => void) | null>(null);

  const look = async () => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    setMicrophones(devices.filter(({ kind, deviceId, label }) => kind === "audioinput" && label !== "" && deviceId !== "default" && deviceId !== "communications"));
  };

  useEffect(() => {
    void look();
    return () => finish.current?.();
  }, []);

  const fail = (error: unknown) => setTest({ kind: "trouble", trouble: troubleOf(error), detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });

  const run = async () => {
    finish.current?.();
    setTest({ kind: "listening", level: 0 });
    let over = false;
    let loudest = 0;
    let leave: (() => void) | null = null;
    const end = () => {
      over = true;
      window.clearTimeout(timer);
      leave?.();
    };
    const timer = window.setTimeout(() => {
      end();
      if (loudest === 0) {
        fail(new MutedError("Only silence arrived."));
      } else {
        setTest({ kind: "quiet" });
      }
    }, testMs);
    finish.current = end;
    try {
      leave = await takeSound(
        (block) => {
          if (over) {
            return;
          }
          const level = Math.sqrt(block.reduce((sum, sample) => sum + sample * sample, 0) / block.length);
          loudest = Math.max(loudest, level);
          if (level > clear) {
            end();
            setTest({ kind: "heard" });
          } else {
            setTest({ kind: "listening", level });
          }
        },
        () => {
          end();
          fail(new DOMException("The microphone went away.", "NotReadableError"));
        },
      );
      if (over) {
        leave();
      }
      void look();
    } catch (error) {
      end();
      fail(error);
    }
  };

  return (
    <div className="flex flex-col gap-3 py-2">
      <div className="flex items-center gap-3">
        <span className="tile-green grid h-9 w-9 shrink-0 place-items-center rounded-[11px]">
          <Icon name="mic" className="h-[18px] w-[18px]" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14.5px] font-semibold text-ink">Let me use your microphone</span>
          <span className="text-[12.5px] leading-snug text-ink-muted">{allowed ? "I can hear you when you call me" : "I can't hear you until you allow it"}</span>
        </span>
        <Switch
          on={allowed}
          label="Let me use your microphone"
          disabled={false}
          hint={allowed ? "Stop using my microphone" : "Allow the microphone"}
          onFlip={() => {
            finish.current?.();
            setTest({ kind: "idle" });
            allowMicrophone(!allowed);
          }}
        />
      </div>
      {allowed && (
        <>
          {microphones.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] text-ink-muted">Which microphone</span>
              <select value={chosen ?? ""} onChange={(event) => chooseMicrophone(event.target.value === "" ? null : event.target.value)} className={`${field.text} [&>option]:text-[#0b140f]`}>
                <option value="">The one Windows uses</option>
                {microphones.map(({ deviceId, label }) => (
                  <option key={deviceId} value={deviceId}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex items-center gap-3">
            <button type="button" disabled={test.kind === "listening"} onClick={() => void run()} className={button.compact}>
              Test it
            </button>
            {test.kind === "listening" && (
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-[13px] font-semibold text-ink">Say something...</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-white/15 light:bg-[#d5e2da]">
                  <span className="block h-full rounded-full bg-green-400" style={{ width: `${Math.min(100, (test.level / clear) * 100)}%` }} />
                </span>
              </span>
            )}
            {test.kind === "heard" && (
              <span role="status" className="text-[14px] font-semibold text-green-300 light:text-green-600">
                I hear you, buddy
              </span>
            )}
          </div>
          {test.kind === "quiet" && <p role="alert" className="text-[13px] leading-snug text-status-wait">The microphone works, but you are very quiet, buddy. Come closer or choose another one.</p>}
          {test.kind === "trouble" && (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p className="text-[13px] leading-snug text-red-400">{troubleWords.computer[test.trouble]}</p>
              <p className="max-w-full text-[11.5px] break-words text-ink-muted">{test.detail}</p>
              {test.trouble === "blocked" && (
                <button type="button" onClick={() => void bridge.microphonePage()} className={button.compact}>
                  Open the Windows page
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
