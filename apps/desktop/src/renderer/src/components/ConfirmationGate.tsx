import type { ConfirmDecision, ConfirmRequest, Effect, Risk } from "@venom/contracts";
import { useEffect, useRef } from "react";
import type { Closed } from "../tasks-state.ts";
import { surface, text } from "../ui.ts";
import { DecisionCard, RefuseButton, SlideToConfirm } from "./Decision.tsx";
import { type IconName } from "./Icon.tsx";
import { Chip } from "./TaskFold.tsx";

const reasonLook: Record<Effect, { readonly word: string; readonly icon: IconName }> = {
  deletes: { word: "Deletes something", icon: "trash" },
  pays: { word: "Spends money", icon: "warning" },
  uses_credential: { word: "Uses a password", icon: "lock" },
  posts: { word: "Sends or posts", icon: "send" },
  reaches_outside: { word: "Goes online", icon: "globe" },
};

const riskWords: Record<Risk, string> = {
  low: "Low risk",
  medium: "Medium risk",
  high: "High risk",
};

const outcomeWords: Record<Closed["answered"]["outcome"], string> = {
  approved: "Approved",
  declined: "Declined",
  stopped: "Stopped",
};

export interface ConfirmationGateProps {
  readonly queue: readonly ConfirmRequest[];
  readonly closed: readonly Closed[];
  readonly deviceId: string;
  readonly sending: ReadonlySet<string>;
  readonly onAnswer: (request: ConfirmRequest, decision: ConfirmDecision) => void;
  readonly onSeen: (stepId: string) => void;
}

function Notice({ closed, onSeen }: { readonly closed: Closed; readonly onSeen: (stepId: string) => void }) {
  const { request, answered } = closed;

  useEffect(() => {
    const timer = window.setTimeout(() => onSeen(request.step_id), 3000);
    return () => window.clearTimeout(timer);
  }, [onSeen, request.step_id]);

  return (
    <div role="status" className={`fixed bottom-24 left-1/2 z-40 -translate-x-1/2 px-4 py-3 ${surface.overlay}`}>
      <p className={text.support}>
        {answered.outcome === "stopped" ? "The confirmation closed because everything was stopped." : `${outcomeWords[answered.outcome]} on ${answered.device_name ?? "another device"}.`}
      </p>
    </div>
  );
}

export function ConfirmationGate({ queue, closed, deviceId, sending, onAnswer, onSeen }: ConfirmationGateProps) {
  const request = queue[0];
  const cancel = useRef<HTMLButtonElement>(null);
  const elsewhere = closed.find((entry) => entry.answered.device_id !== deviceId);

  useEffect(() => {
    cancel.current?.focus();
  }, [request?.step_id]);

  if (request === undefined) {
    return elsewhere === undefined ? null : <Notice closed={elsewhere} onSeen={onSeen} />;
  }

  const busy = sending.has(request.step_id);
  const quiet = "border-line bg-white/[0.04] text-ink-muted";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="VENOM needs your yes"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          onAnswer(request, "decline");
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[6px] sm:items-center sm:p-6 light:bg-[#0b140f]/25"
    >
      <DecisionCard
        dialog
        tone="amber"
        eyebrow="VENOM needs your yes"
        title={request.plain_language}
        onSee={null}
        aside={queue.length > 1 ? <span className={`tabular shrink-0 ${text.detail} text-ink-muted`}>1 of {queue.length}</span> : null}
        details={
          <>
            <Chip className="border-status-wait/40 bg-status-wait/[0.08] text-status-wait" icon="shield">
              {riskWords[request.risk]}
            </Chip>
            <Chip className={quiet} icon="laptop">
              {request.target_name}
            </Chip>
            {request.reasons.map((reason) => (
              <Chip key={reason} className={quiet} icon={reasonLook[reason].icon}>
                {reasonLook[reason].word}
              </Chip>
            ))}
            {!request.reversible && (
              <Chip className="border-red-400/35 bg-red-400/[0.07] text-red-300" icon="warning">
                Cannot be undone
              </Chip>
            )}
          </>
        }
      >
        <RefuseButton ref={cancel} label="No" icon="cross" busy={busy} onRefuse={() => onAnswer(request, "decline")} />
        <SlideToConfirm label="Slide to approve" busyLabel="Sending" icon="check" tone="amber" busy={busy} onConfirm={() => onAnswer(request, "approve")} />
      </DecisionCard>
    </div>
  );
}
