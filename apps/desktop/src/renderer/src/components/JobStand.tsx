import type { BuildStand } from "../../../shared/build-view.ts";
import "../plan.css";

export function JobStand({ stand, working }: { readonly stand: BuildStand; readonly working: boolean }) {
  return (
    <dl className="stand" aria-label="Where the work stands">
      <div>
        <dt>Done</dt>
        <dd>
          {stand.done} of {stand.total}
        </dd>
      </div>
      {!working && stand.at !== null && (
        <div>
          <dt>Stopped in</dt>
          <dd>
            {stand.at}, after step {stand.step}
          </dd>
        </div>
      )}
      {stand.next !== null && (
        <div>
          <dt>Next</dt>
          <dd>{stand.next}</dd>
        </div>
      )}
      {stand.checked !== null && <p>{stand.checked}</p>}
    </dl>
  );
}
