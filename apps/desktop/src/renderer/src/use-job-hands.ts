import type { Task } from "@venom/contracts";
import { useEffect, useRef, useState } from "react";
import type { VenomBridge } from "../../shared/bridge.ts";
import { handsStarting, withBuild, type BuildView, type CoverView } from "../../shared/build-view.ts";

export interface JobHands {
  readonly job: CoverView | null;
  readonly busy: boolean;
  readonly mine: (task: Task | null) => boolean;
}

export function handsJob(builds: readonly BuildView[], task: string | null, past: ReadonlySet<string>): BuildView | null {
  return task === null ? null : (builds.find(({ live }) => live?.hands === task) ?? (past.has(task) ? null : (builds.find(({ live }) => live?.hands === handsStarting) ?? null)));
}

export function useJobHands(bridge: VenomBridge, task: string | null): JobHands {
  const [builds, setBuilds] = useState<readonly BuildView[]>([]);
  const [tone, setTone] = useState(0);
  const past = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    const paint = (view: CoverView | null) => active && view !== null && setTone(view.tone);
    const leave = [bridge.onBuild((view) => setBuilds((known) => withBuild(known, view))), bridge.onCover(paint)];
    void bridge.cover().then(paint, () => undefined);
    void bridge.builds().then(
      (saved) => active && setBuilds((known) => known.reduce(withBuild, [...saved])),
      () => undefined,
    );
    return () => {
      active = false;
      leave.forEach((stop) => stop());
    };
  }, [bridge]);

  const build = handsJob(builds, task, past.current);
  if (task !== null && build?.live?.hands === task) {
    past.current.add(task);
  }
  return { job: build === null ? null : { size: "mini", tone, build }, busy: builds.some(({ state }) => state === "building"), mine: (one) => one !== null && past.current.has(one.id) };
}
