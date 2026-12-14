import { useEffect, useState } from "react";
import type { BlockerState, VenomBridge } from "../../shared/bridge.ts";

const calm: BlockerState = { shown: null, held: null };

export function useBlocker(bridge: VenomBridge): BlockerState {
  const [state, setState] = useState<BlockerState>(calm);

  useEffect(() => {
    let active = true;
    void bridge.blocker().then((now) => {
      if (active) {
        setState(now);
      }
    });
    const stop = bridge.onBlocker((next) => setState(next));
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);

  return state;
}
