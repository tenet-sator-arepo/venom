import type { Task, TaskMove } from "@venom/contracts";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Vision } from "../../../shared/bridge.ts";
import type { CoverView } from "../../../shared/build-view.ts";
import { actOf } from "../act-words.ts";
import { spentWords } from "../box-view.ts";
import { ringColors } from "../cover-scene.ts";
import { useTheme } from "../use-theme.ts";
import { boxColor } from "../world-view.ts";
import { Icon } from "./Icon.tsx";
import { Stage } from "./JobCover.tsx";
import "../job-window.css";

const actRing = { looking: 3, thinking: 0, moving: 2 } as const;

export function JobShell({ job, waits, children }: { readonly job: CoverView; readonly waits: boolean; readonly children: ReactNode }) {
  const { body } = boxColor(job.tone);
  return (
    <section aria-label={`Your job ${job.build.name}`} className={waits ? "jobwin jobwin-waits" : "jobwin"} style={{ "--job": body } as CSSProperties}>
      {children}
    </section>
  );
}

interface JobTopProps {
  readonly job: CoverView;
  readonly ring: number | null;
  readonly onStop: () => void;
  readonly onOpen: () => void;
}

export function JobTop({ job, ring, onStop, onOpen }: JobTopProps) {
  const { theme } = useTheme();
  const { build } = job;
  const total = build.parts.reduce((sum, part) => sum + part.total, 0);
  const done = build.parts.reduce((sum, part) => sum + part.done, 0);
  return (
    <header className="jobwin-top">
      <Stage view={job} theme={theme} ring={ring} />
      <div>
        <h1>{build.name}</h1>
        <p title={build.live?.piece}>{build.live?.piece}</p>
        <strong>
          {build.percent}%<small>{`Piece ${Math.min(done + 1, Math.max(1, total))} of ${Math.max(1, total)}`}</small>
        </strong>
        <nav>
          <button type="button" onClick={onOpen}>
            Open
          </button>
          <button type="button" className="jobwin-stop" onClick={onStop}>
            Stop
          </button>
        </nav>
      </div>
    </header>
  );
}

export function handsRing(move: TaskMove | null, vision: Vision | null): number {
  return actRing[actOf(move, vision).state];
}

export function JobNow({ task, move, vision }: { readonly task: Task; readonly move: TaskMove | null; readonly vision: Vision | null }) {
  const { state, verb, what } = actOf(move, vision);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);
  return (
    <div className="jobwin-act">
      <i style={{ background: ringColors[actRing[state]] }} aria-hidden="true" />
      <span aria-live="polite">
        {verb}
        {what !== null && <b> {what}</b>}
      </span>
      <time>{spentWords(now - Date.parse(task.created_at))}</time>
    </div>
  );
}

export function JobSteps({ task }: { readonly task: Task }) {
  return task.checklist.length === 0 ? null : (
    <ol className="jobwin-steps">
      {task.checklist.map((step) => (
        <li key={step.words} className={`jobwin-${step.state}`} title={step.words}>
          {step.state === "now" && step.words}
        </li>
      ))}
    </ol>
  );
}

export function JobAsks({ words }: { readonly words: string }) {
  return (
    <div className="jobwin-asks">
      <Icon name="chat" className="h-5 w-5" />
      <p>{words}</p>
    </div>
  );
}
