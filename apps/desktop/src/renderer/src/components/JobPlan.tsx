import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BuildPlan } from "../../../shared/build-view.ts";
import { button } from "../ui.ts";
import type { WorldJob } from "../world-view.ts";
import { JobGrow } from "./JobGrow.tsx";
import { JobLive } from "./JobLive.tsx";
import { JobStand } from "./JobStand.tsx";
import "../plan.css";

export interface JobPlanProps {
  readonly job: WorldJob;
  readonly starting: boolean;
  readonly adding: boolean;
  readonly onFront: (front: boolean) => void;
  readonly onUnderstood: () => void;
  readonly onRead: () => Promise<BuildPlan | null>;
  readonly onAdd: (words: string) => Promise<string | null>;
  readonly onIdea: (what: string, yes: boolean) => Promise<string | null>;
  readonly onStart: () => void;
  readonly onClose: () => void;
}

const stateWords = { done: "Done", now: "Working on it", next: "Not started", stuck: "Not solved yet" } as const;

export function JobPlan({ job, starting, adding, onFront, onUnderstood, onRead, onAdd, onIdea, onStart, onClose }: JobPlanProps) {
  const [plan, setPlan] = useState<BuildPlan | null>(null);
  const read = useRef(onRead);
  read.current = onRead;
  const ready = job.state === "ready";
  const changing = ready ? "" : job.line;
  const change = useRef<HTMLDivElement>(null);
  const moved = `${job.state}:${job.stand?.done}:${job.stand?.total}:${job.stand?.at}`;

  useEffect(() => {
    let here = true;
    void read.current().then((found) => here && setPlan(found), () => undefined);
    return () => {
      here = false;
    };
  }, [moved]);

  useEffect(() => {
    if (adding) {
      change.current?.querySelector("textarea")?.focus();
    }
  }, [adding]);

  const pieces = plan?.parts.reduce((sum, part) => sum + part.pieces.length, 0) ?? 0;

  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 backdrop-blur-[3px]" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="The plan" className="plan glass-strong animate-rise rounded-overlay" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>{ready ? "Here is my plan, buddy" : "The plan"}</h2>
          <p>
            {job.title}
            {plan !== null && `: ${plan.parts.length} ${plan.parts.length === 1 ? "part" : "parts"}, ${pieces} ${pieces === 1 ? "piece" : "pieces"} of work`}
          </p>
        </header>
        <div className="plan-body">
          {job.stand !== null && !ready && job.state !== "done" && <JobStand stand={job.stand} working={job.live !== null} />}
          {job.live !== null && <JobLive live={job.live} onFront={onFront} />}
          {plan !== null && (
            <>
              <p className="plan-how">{plan.stack}</p>
              <ol className="plan-parts">
                {plan.parts.map((part, index) => (
                  <li key={`${index}:${part.name}`}>
                    <h3>
                      <span>{index + 1}</span>
                      {part.name}
                    </h3>
                    <p>{part.result}</p>
                    <ul>
                      {part.pieces.map((piece, place) => (
                        <li key={`${place}:${piece.name}`}>
                          <details>
                            <summary>
                              <i className={`plan-${piece.state}`} role="img" aria-label={stateWords[piece.state]} title={stateWords[piece.state]} />
                              {piece.name}
                            </summary>
                            <p>{piece.task}</p>
                          </details>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
              {plan.needs.length > 0 && (
                <section>
                  <h3>I will ask you for</h3>
                  <p>{plan.needs.join(", ")}</p>
                </section>
              )}
              {plan.remains.length > 0 && (
                <section>
                  <h3>Yours to arrange, outside VENOM</h3>
                  <ul className="plan-remains">
                    {plan.remains.map((remark) => (
                      <li key={remark.what}>
                        <b>{remark.what}</b>
                        <small>{remark.why}</small>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <JobGrow ideas={job.ideas} open={false} onAdd={onAdd} onIdea={onIdea} />
            </>
          )}
        </div>
        <div ref={change} className="plan-change">
          <JobGrow ideas={[]} open onAdd={onAdd} onIdea={onIdea} />
        </div>
        <footer>
          <small role="status">{ready ? "Nothing is made yet. The work begins when you press Start." : changing}</small>
          <button type="button" className={button.compact} onClick={onUnderstood}>
            What it understood
          </button>
          <button type="button" className={button.secondary} onClick={onClose}>
            {ready ? "Later" : "Close"}
          </button>
          {ready && (
            <button type="button" className={button.primary} disabled={starting} onClick={onStart}>
              Start the work
            </button>
          )}
        </footer>
      </section>
    </div>,
    document.body,
  );
}
