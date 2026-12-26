import { useState } from "react";
import { isBuilding, pageHost, type BuildAnswer, type BuildPaper, type BuildView, type KeyStep } from "../../../shared/build-view.ts";
import { button } from "../ui.ts";
import { Icon } from "./Icon.tsx";

export interface BuildCardProps {
  readonly build: BuildView;
  readonly onStart: (id: string) => Promise<string | null>;
  readonly onStop: (id: string) => void;
  readonly onKey: (id: string, key: string, step: KeyStep) => Promise<BuildAnswer>;
  readonly onOpen: (id: string, what: BuildPaper) => void;
}

export function BuildCard({ build, onStart, onStop, onKey, onOpen }: BuildCardProps) {
  const [open, setOpen] = useState(true);
  const [said, setSaid] = useState<string | null>(null);
  const { need } = build;
  const press = (step: KeyStep) => {
    if (need !== null) {
      void onKey(build.job, need.key, step).then((answer) => setSaid(answer.ok ? null : answer.reason));
    }
  };
  const working = build.state === "planning" || build.state === "building";
  return (
    <aside aria-label={`Building ${build.name}`} className="glass-strong animate-rise fixed right-6 bottom-6 z-30 flex max-h-[78vh] w-[400px] max-w-[calc(100vw-48px)] flex-col overflow-hidden rounded-overlay">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-3 p-4 text-left">
        <b className="text-[22px] font-black text-venom tabular-nums">{build.percent}%</b>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[15px] text-ink">{build.name}</b>
          <small className="block truncate text-[13px] text-ink-muted" aria-live="polite">
            {build.line}
          </small>
        </span>
      </button>
      {open && (
        <div className="min-h-0 overflow-y-auto px-4 pb-4">
          {need !== null && (
            <section className="mb-4 rounded-panel border border-venom/50 p-3">
              <b className="text-[15px] text-ink">{need.name}</b>
              <p className="mt-1 text-[13px] text-ink-muted">{need.why}</p>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] text-ink">
                {need.steps.map((step) => (
                  <li key={step.say}>
                    {step.say}
                    {step.personal && <span className="ml-1.5 font-bold text-venom">Only you</span>}
                  </li>
                ))}
              </ol>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={button.primary} onClick={() => press("page")}>
                  Lead me to {pageHost(need.page)}
                </button>
                <button type="button" className={button.secondary} onClick={() => press("place")}>
                  I have it, show me where to paste
                </button>
                <button type="button" className={button.secondary} onClick={() => press("finished")}>
                  I finished
                </button>
              </div>
              {said !== null && <p className="mt-2 text-[13px] font-semibold text-ink">{said}</p>}
            </section>
          )}
          <ul className="space-y-2">
            {build.parts.map((part) => (
              <li key={part.name} title={part.result} className="flex items-center gap-2 text-[13px]">
                <span className={`min-w-0 flex-1 truncate ${part.done === part.total ? "text-ink-muted" : "text-ink"}`}>{part.name}</span>
                <span className="text-ink-muted tabular-nums">
                  {part.done}/{part.total}
                </span>
              </li>
            ))}
          </ul>
          {build.remarks.length > 0 && (
            <section className="mt-4">
              <b className="text-[14px] text-ink">What remains</b>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-ink">
                {build.remarks.map((remark) => (
                  <li key={remark.what}>
                    {remark.what}. <span className="text-ink-muted">{remark.why}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {build.parts.length > 0 && (
              <>
                <button type="button" className={button.compact} onClick={() => onOpen(build.job, "plan")}>
                  What it understood
                </button>
                <button type="button" className={button.compact} onClick={() => onOpen(build.job, "folder")}>
                  Open the project
                </button>
              </>
            )}
            {working ? (
              <button type="button" className={button.destructive} onClick={() => onStop(build.job)}>
                <Icon name="stop" className="h-4 w-4" />
                Stop
              </button>
            ) : (
              !isBuilding(build) && build.state !== "done" && (
                <button type="button" className={button.compact} onClick={() => void onStart(build.job).then(setSaid)}>
                  Go on
                </button>
              )
            )}
          </div>
          {need === null && said !== null && <p className="mt-2 text-[13px] font-semibold text-ink">{said}</p>}
        </div>
      )}
    </aside>
  );
}
