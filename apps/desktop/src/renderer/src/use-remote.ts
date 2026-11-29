import { useEffect, useRef, useState } from "react";
import type { VenomBridge } from "../../shared/bridge.ts";
import type { LiveScreen } from "./live-screen.ts";
import { RemoteQueue, type RemoteControl } from "./remote.ts";

export function useRemote(bridge: VenomBridge, live: LiveScreen<MediaStream>, held: boolean, resume: () => void): RemoteControl {
  const [on, setOn] = useState(false);
  const targetId = live.phase === "live" ? (live.watching?.id ?? null) : null;
  const active = on && targetId !== null;
  const route = useRef({ bridge, targetId: active ? targetId : null });
  route.current = { bridge, targetId: active ? targetId : null };
  const [queue] = useState(
    () =>
      new RemoteQueue(async (action) => {
        const { bridge: current, targetId: target } = route.current;
        if (target !== null) {
          await current.remote(target, action);
        }
      }),
  );

  useEffect(() => {
    if (!active || targetId === null) {
      queue.clear();
      return;
    }
    let current = true;
    void bridge.remoteSession(targetId, true).then((result) => {
      if (current && !result.ok) {
        setOn(false);
      }
    });
    return () => {
      current = false;
      queue.clear();
      void bridge.remoteSession(targetId, false);
    };
  }, [bridge, active, targetId, queue]);

  return {
    ready: targetId !== null,
    on: active,
    paused: active && held,
    toggle: () => setOn((value) => !value),
    send: (action) => {
      if (active) {
        queue.push(action);
      }
    },
    resume,
  };
}
