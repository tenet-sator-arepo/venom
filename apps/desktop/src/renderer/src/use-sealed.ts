import { useCallback, useEffect, useState } from "react";
import type { SealedAsk, VenomBridge } from "../../shared/bridge.ts";

export interface SealedState {
  readonly ask: SealedAsk | null;
  seal(secret: string | null): Promise<boolean>;
}

export function useSealed(bridge: VenomBridge): SealedState {
  const [ask, setAsk] = useState<SealedAsk | null>(null);

  useEffect(() => {
    let active = true;
    void bridge.sealed().then((now) => {
      if (active) {
        setAsk(now);
      }
    });
    const stop = bridge.onSealed((next) => setAsk(next));
    return () => {
      active = false;
      stop();
    };
  }, [bridge]);

  const seal = useCallback(async (secret: string | null) => (ask === null ? false : bridge.seal(ask.id, secret)), [ask, bridge]);

  return { ask, seal };
}
