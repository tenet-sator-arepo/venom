import { useEffect, useState } from "react";
import type { CoverShown, PlannedBy } from "../../shared/build-view.ts";

export interface Planned {
  readonly job: string;
  readonly by: PlannedBy;
}

function plannedOf(view: CoverShown | null): Planned | null {
  return view === null || view.size === "notice" || view.by === null || view.build.state !== "building" ? null : { job: view.build.job, by: view.by };
}

export function usePlanned(): Planned | null {
  const [planned, setPlanned] = useState<Planned | null>(null);

  useEffect(() => {
    let heard = false;
    const leave = window.venom.onCover((view) => {
      heard = true;
      setPlanned(plannedOf(view));
    });
    void window.venom.cover().then((view) => !heard && setPlanned(plannedOf(view)), () => undefined);
    return leave;
  }, []);

  return planned;
}
