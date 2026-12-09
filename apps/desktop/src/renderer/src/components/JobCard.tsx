import type { Device, Task, TaskMove } from "@venom/contracts";
import { useEffect } from "react";
import { movesSoFar } from "../move-words.ts";
import { isOpen } from "../tasks-state.ts";
import { jobTitle } from "../chat-folds.ts";
import { button, text } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { Pipe } from "./Pipe.tsx";
import { routeTag } from "./StepList.tsx";

export interface JobCardProps {
  readonly task: Task | undefined;
  readonly moves: readonly TaskMove[];
  readonly loaded: boolean;
  readonly deviceId: string;
  readonly devices: readonly Device[];
  readonly stopping: boolean;
  readonly onLoad: (taskId: string) => void;
  readonly onStop: (taskId: string) => void;
  readonly onWatch: () => void;
}

const closedLook: Partial<Record<Task["status"], { readonly word: string; readonly tone: string; readonly bar: string }>> = {
  completed: { word: "Done", tone: "text-green-400 light:text-green-200", bar: "bg-green-400 shadow-[0_0_12px_2px_rgba(31,242,92,0.75)]" },
  failed: { word: "Did not finish", tone: "text-status-wait", bar: "bg-status-wait shadow-[0_0_12px_2px_rgba(242,196,109,0.6)]" },
};

const stoppedLook = { word: "Stopped", tone: "text-ink-muted", bar: "bg-ink-muted" };

function headline(task: Task, open: boolean, waiting: boolean, asking: boolean): string {
  if (asking) {
    return "Waiting for your answer";
  }
  if (waiting) {
    return "Waiting for you";
  }
  return open ? "Working on it" : (closedLook[task.status] ?? stoppedLook).word;
}

export function JobCard({ task, moves, loaded, deviceId, devices, stopping, onLoad, onStop, onWatch }: JobCardProps) {
  const taskId = task?.id ?? null;

  useEffect(() => {
    if (taskId !== null && !loaded) {
      onLoad(taskId);
    }
  }, [taskId, loaded, onLoad]);

  if (task === undefined) {
    return <p className={`mt-3 ${text.support}`}>This job is no longer among your recent tasks.</p>;
  }
  const open = isOpen(task);
  const look = closedLook[task.status] ?? stoppedLook;
  const asking = task.status === "awaiting_confirmation" && moves.at(-1)?.status === "asking";
  const waiting = task.status === "awaiting_confirmation" && !asking;
  const working = open && !waiting && !asking;

  return (
    <section aria-label="Job" className={`relative mt-3 flex w-full flex-col gap-3 rounded-[18px] py-3.5 pr-3.5 pl-6 ${open ? "glass-glow" : "glass"}`}>
      <span aria-hidden="true" className={`absolute top-3.5 bottom-3.5 left-3 w-[4px] rounded-full ${working ? "bg-green-400 shadow-[0_0_12px_2px_rgba(31,242,92,0.75)]" : open ? "bg-status-wait shadow-[0_0_12px_2px_rgba(242,196,109,0.6)]" : look.bar}`} />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <span className="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5" aria-live="polite">
          <span className="truncate text-[16.5px] font-bold text-ink">{jobTitle(task, task.request_text)}</span>
          <span className={`text-[14.5px] ${open ? (working ? "text-ink" : "text-status-wait") : look.tone}`}>{headline(task, open, waiting, asking)}</span>
          <span className="truncate font-mono text-[12px] text-ink-muted">
            {routeTag(task.target_device_id, deviceId, devices)} · {movesSoFar(task, open)}
          </span>
        </span>
        {open && (
          <span className="flex shrink-0 items-center gap-2">
            <button type="button" className={button.compact} onClick={onWatch}>
              <Icon name="screen" className="h-4 w-4" />
              Watch live
            </button>
            <button type="button" className={button.destructive} disabled={stopping} onClick={() => onStop(task.id)}>
              <Icon name="stop" className="h-3.5 w-3.5" />
              {stopping ? "Stopping…" : "Stop"}
            </button>
          </span>
        )}
      </div>
      {open && <Pipe steps={task.checklist} tone={working ? "green" : "amber"} />}
    </section>
  );
}
