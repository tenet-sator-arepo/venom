import type { OwnRule } from "@venom/contracts";
import { useCallback, useEffect, useState } from "react";
import type { ConnectionState, VenomBridge } from "../../shared/bridge.ts";

export interface OwnRulesState {
  readonly rules: readonly OwnRule[];
  readonly busy: boolean;
  readonly failure: string | null;
  add(words: string): Promise<boolean>;
  remove(ruleId: string): Promise<boolean>;
}

export function useOwnRules(bridge: VenomBridge, connection: ConnectionState): OwnRulesState {
  const [rules, setRules] = useState<readonly OwnRule[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (connection === "online") {
      void bridge.ownRules().then((result) => {
        if (active && result.ok) {
          setRules(result.list.rules);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [bridge, connection]);

  const add = useCallback(
    async (words: string) => {
      setBusy(true);
      try {
        const result = await bridge.addOwnRule(words);
        setFailure(result.ok ? null : result.reason);
        if (result.ok) {
          setRules((now) => [...now, result.rule]);
        }
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [bridge],
  );

  const remove = useCallback(
    async (ruleId: string) => {
      setBusy(true);
      try {
        const result = await bridge.removeOwnRule(ruleId);
        setFailure(result.ok ? null : result.reason);
        if (result.ok) {
          setRules((now) => now.filter((rule) => rule.id !== ruleId));
        }
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [bridge],
  );

  return { rules, busy, failure, add, remove };
}
