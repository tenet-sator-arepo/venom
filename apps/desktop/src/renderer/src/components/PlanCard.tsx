import type { Device, Step, Task } from "@venom/contracts";
import { howItRuns, whyItAsks } from "../plan-words.ts";
import { button, mark, text } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { lookOfTask, routeTag, stepLook } from "./StepList.tsx";

export interface PlanCardProps {
  readonly task: Task | undefined;
  readonly deviceId: string;
  readonly devices: readonly Device[];
  readonly discarding: boolean;
  readonly starting: boolean;
  readonly output: (stepId: string) => string | null;
  readonly onDiscard: (taskId: string) => void;
  readonly onRun: (taskId: string) => void;
  readonly actions?: boolean;
}

interface PlanStepProps {
  readonly step: Step;
  readonly position: number;
  readonly started: boolean;
  readonly live: string | null;
}

function ScriptOutput({ step, live }: { readonly step: Step; readonly live: string | null }) {
  const shown = step.status === "running" || step.output === null ? live : step.output;
  if (shown === null || shown.trim() === "") {
    return null;
  }
  return (
    <pre
      aria-label="Script output"
      aria-live={step.status === "running" ? "polite" : "off"}
      className="well mt-1 max-h-56 overflow-auto rounded-xl p-3 font-mono text-[12px] leading-normal whitespace-pre-wrap break-words text-ink"
    >
      {shown}
    </pre>
  );
}

function PlanStep({ step, position, started, live }: PlanStepProps) {
  const look = stepLook[step.status];
  return (
    <li className="glass flex items-start gap-3 rounded-2xl p-3">
      {started ? (
        <span className={`glass grid h-8 w-8 shrink-0 place-items-center rounded-full ${look.tone}`} title={look.word}>
          <Icon name={look.icon} className="h-4 w-4" />
        </span>
      ) : (
        <span className="tile-green grid h-8 w-8 shrink-0 place-items-center rounded-full font-mono text-[13px] font-bold">{position}</span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
        <span className="text-[15px] font-semibold text-ink">{step.summary}</span>
        <span className={`${text.support} break-words`}>{started ? `${look.word}. ${howItRuns(step.spec)}` : howItRuns(step.spec)}</span>
        {step.spec.name === "run_script" && (
          <details className="group" open={!started}>
            <summary className={`${button.mini} -ml-2 cursor-pointer list-none`}>
              <Icon name="chevron" className="h-3 w-3 transition-transform duration-140 group-open:rotate-180" />
              Show the script
            </summary>
            <pre className="well mt-1.5 max-h-48 overflow-auto rounded-xl p-3 font-mono text-[12px] leading-normal whitespace-pre-wrap break-words text-ink">
              {step.spec.code}
            </pre>
          </details>
        )}
        {step.spec.name === "run_script" ? (
          <ScriptOutput step={step} live={live} />
        ) : (
          started && step.output !== null && step.status !== "pending" && <span className={`${text.support} break-words`}>{step.output}</span>
        )}
        {!started &&
          (step.requires_confirmation ? (
            <span className={`${mark.reason} mt-0.5 self-start`}>{whyItAsks(step)}</span>
          ) : (
            !step.reversible && <span className={`${text.detail} text-ink-faint`}>Cannot be undone</span>
          ))}
      </span>
    </li>
  );
}

export function PlanCard({ task, deviceId, devices, discarding, starting, output, onDiscard, onRun, actions = true }: PlanCardProps) {
  if (task === undefined) {
    return <p className={`mt-3 border-t border-line-subtle pt-3 ${text.support}`}>This plan is no longer among your recent tasks.</p>;
  }
  const look = lookOfTask(task);
  const planned = task.status === "planned";
  const offline = planned && task.target_device_id !== null && !devices.some((device) => device.id === task.target_device_id && device.status === "active");
  return (
    <section aria-label="Plan" className="mt-3 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className={`flex items-center gap-1.5 text-[13.5px] font-semibold ${look.tone}`}>
          <Icon name={look.icon} className="h-4 w-4" />
          <span>{look.word}</span>
        </span>
        <span className="glass flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium text-ink">
          <Icon name="laptop" className="h-3.5 w-3.5" />
          {routeTag(task.target_device_id, deviceId, devices)}
        </span>
      </div>
      <ol className="flex flex-col gap-2">
        {task.plan.map((step) => (
          <PlanStep key={step.id} step={step} position={step.order + 1} started={!planned} live={output(step.id)} />
        ))}
      </ol>
      {planned ? (
        actions && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={button.gateApprove} disabled={starting || discarding} onClick={() => onRun(task.id)}>
                <Icon name="play" className="h-3.5 w-3.5" />
                {starting ? "Starting…" : "Run it"}
              </button>
              <button type="button" className={button.compact} disabled={discarding || starting} onClick={() => onDiscard(task.id)}>
                <Icon name="cross" className="h-3.5 w-3.5" />
                {discarding ? "Discarding…" : "Discard plan"}
              </button>
            </div>
            <p className={text.support}>{offline ? "That computer is offline right now, so it cannot run this yet." : "Nothing runs until you press Run it or say \"run it\"."}</p>
          </div>
        )
      ) : (
        task.result !== null && <p className={text.support}>{task.result}</p>
      )}
    </section>
  );
}
