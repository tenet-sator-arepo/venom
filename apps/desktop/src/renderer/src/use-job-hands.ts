import { useEffect, useState } from "react";
import type { VenomBridge } from "../../shared/bridge.ts";
import { withBuild, type BuildView } from "../../shared/build-view.ts";

export function useJobHands(bridge: VenomBridge, task: string | null): string | null {
  const [builds, setBuilds] = useState<readonly BuildView[]>([]);

  useEffect(() => {
    let active = true;
    const leave = bridge.onBuild((view) => setBuilds((known) => withBuild(known, view)));
    void bridge.builds().then(
      (saved) => active && setBuilds((known) => known.reduce(withBuild, [...saved])),
      () => undefined,
    );
    return () => {
      active = false;
      leave();
    };
  }, [bridge]);

  return task === null ? null : (builds.find((build) => build.live?.hands === task)?.name ?? null);
}
