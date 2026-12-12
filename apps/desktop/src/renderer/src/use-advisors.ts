import type { Advisor, AdvisorAdd, AdvisorChange } from "@venom/contracts";
import { useCallback, useEffect, useState } from "react";
import type { ConnectionState, VenomBridge } from "../../shared/bridge.ts";

export function checkWords({ name, kind, where, browser }: Pick<Advisor, "name" | "kind" | "where" | "browser">): string {
  const place = kind === "app" ? `the ${where} app on this computer` : `${where} in ${browser ?? "my default browser"}`;
  return `Open my advisor ${name} (${place}) and check that it opens and that I am signed in. Do not ask it anything, just tell me whether it is ready or what I need to do.`;
}

export interface AdvisorsState {
  readonly advisors: readonly Advisor[];
  readonly busy: boolean;
  readonly failure: string | null;
  readonly checking: string | null;
  add(advisor: AdvisorAdd): Promise<boolean>;
  change(advisorId: string, change: AdvisorChange): Promise<boolean>;
  remove(advisorId: string): Promise<boolean>;
  reload(): Promise<boolean>;
}

export function useAdvisors(bridge: VenomBridge, connection: ConnectionState): AdvisorsState {
  const [advisors, setAdvisors] = useState<readonly Advisor[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);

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

  const check = useCallback(
    async (advisor: Pick<Advisor, "name" | "kind" | "where" | "browser">) => {
      const sent = await bridge.send(checkWords(advisor));
      setChecking(sent.ok ? advisor.name : null);
    },
    [bridge],
  );

  const add = useCallback(
    async (advisor: AdvisorAdd) => {
      const done = await run(() => bridge.addAdvisor(advisor));
      if (done) {
        await check(advisor);
      }
      return done;
    },
    [bridge, run, check],
  );

  const change = useCallback(
    async (advisorId: string, next: AdvisorChange) => {
      const done = await run(() => bridge.changeAdvisor(advisorId, next));
      const moved = next.kind !== undefined || next.where !== undefined || next.browser !== undefined;
      const changed = advisors.find((advisor) => advisor.id === advisorId);
      if (done && moved && changed !== undefined) {
        await check({ name: next.name ?? changed.name, kind: next.kind ?? changed.kind, where: next.where ?? changed.where, browser: next.browser === undefined ? changed.browser : next.browser });
      }
      return done;
    },
    [bridge, run, check, advisors],
  );
  const remove = useCallback((advisorId: string) => run(() => bridge.removeAdvisor(advisorId)), [bridge, run]);

  return { advisors, busy, failure, checking, add, change, remove, reload };
}
