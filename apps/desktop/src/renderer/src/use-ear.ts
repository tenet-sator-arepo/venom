import { useEffect, useState } from "react";
import type { VenomBridge, WakeView } from "../../shared/bridge.ts";
import { useChosenMicrophone, useMicrophoneAllowed } from "./voice/consent.ts";
import { takeSound } from "./voice/microphone.ts";

const againMs = 5000;

export function useWake(bridge: VenomBridge): WakeView | null {
  const [view, setView] = useState<WakeView | null>(null);
  useEffect(() => {
    let active = true;
    const follow = (next: WakeView) => active && setView(next);
    void bridge.wake().then(follow);
    const stop = bridge.onWake(follow);
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);
  return view;
}

export function useEar(bridge: VenomBridge): void {
  const allowed = useMicrophoneAllowed();
  const chosen = useChosenMicrophone();
  const hearing = (useWake(bridge)?.hearing ?? false) && allowed;
  useEffect(() => {
    if (!hearing) {
      return;
    }
    let active = true;
    let leave: (() => void) | null = null;
    let timer = 0;
    const again = () => {
      leave = null;
      if (active) {
        timer = window.setTimeout(start, againMs);
      }
    };
    const start = () => {
      takeSound((block) => void bridge.wakeHear(block), again).then((stop) => {
        if (active) {
          leave = stop;
        } else {
          stop();
        }
      }, again);
    };
    start();
    return () => {
      active = false;
      window.clearTimeout(timer);
      leave?.();
    };
  }, [bridge, hearing, chosen]);
}
