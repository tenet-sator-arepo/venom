import type { Advisor, AdvisorAdd, AdvisorChange } from "@venom/contracts";
import { useCallback, useEffect, useState } from "react";
import type { ConnectionState, VenomBridge } from "../../shared/bridge.ts";

export interface AdvisorsState {
  readonly advisors: readonly Advisor[];
  readonly busy: boolean;
  readonly failure: string | null;
  add(advisor: AdvisorAdd): Promise<boolean>;
  change(advisorId: string, change: AdvisorChange): Promise<boolean>;
  remove(advisorId: string): Promise<boolean>;
  reload(): Promise<boolean>;
}

export function useAdvisors(bridge: VenomBridge, connection: ConnectionState): AdvisorsState {
  const [advisors, setAdvisors] = useState<readonly Advisor[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const result = await bridge.advisors();
    if (result.ok) {
      setAdvisors(result.list.advisors);
    }
    return result.ok;
  }, [bridge]);

  useEffect(() => {
    let active = true;
    if (connection === "online") {
      void bridge.advisors().then((result) => {
        if (!active) {
          return;
        }
        if (result.ok) {
          setAdvisors(result.list.advisors);
          setFailure(null);
        } else {
          setFailure(result.reason);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [bridge, connection]);

  const run = useCallback(
    async (work: () => Promise<{ readonly ok: boolean; readonly reason?: string }>) => {
      setBusy(true);
      try {
        const result = await work();
        setFailure(result.ok ? null : (result.reason ?? null));
        if (result.ok) {
          await reload();
        }
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  const add = useCallback((advisor: AdvisorAdd) => run(() => bridge.addAdvisor(advisor)), [bridge, run]);
  const change = useCallback((advisorId: string, next: AdvisorChange) => run(() => bridge.changeAdvisor(advisorId, next)), [bridge, run]);
  const remove = useCallback((advisorId: string) => run(() => bridge.removeAdvisor(advisorId)), [bridge, run]);

  return { advisors, busy, failure, add, change, remove, reload };
}
