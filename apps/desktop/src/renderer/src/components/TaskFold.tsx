import type { ChecklistStep, Device, Message, Task, TaskStatus } from "@venom/contracts";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { answerWords, foldTitle, jobTitle, tookWords } from "../chat-folds.ts";
import { text } from "../ui.ts";
import { EyeButton } from "./Decision.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { routeTag } from "./StepList.tsx";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

interface FoldLook {
  readonly word: string;
  readonly icon: IconName;
  readonly bar: string;
  readonly chip: string;
}

const neutral: FoldLook = { word: "Stopped", icon: "stop", bar: "bg-ink-faint", chip: "border-line bg-white/[0.04] text-ink-muted" };

const foldLook: Partial<Record<TaskStatus, FoldLook>> = {
  completed: { word: "Done", icon: "check", bar: "bg-green-400 shadow-[0_0_12px_2px_rgba(31,242,92,0.75)]", chip: "border-green-400/35 bg-green-400/[0.08] text-green-300" },
  failed: { word: "Did not finish", icon: "pause", bar: "bg-status-wait shadow-[0_0_12px_2px_rgba(242,196,109,0.6)]", chip: "border-status-wait/35 bg-status-wait/[0.08] text-status-wait" },
  stopped: neutral,
  cancelled: neutral,
};

const unknown: FoldLook = { ...neutral, word: "Earlier", icon: "hourglass", bar: "bg-green-400/40" };

function lookOf(task: Task | null): FoldLook {
  return task === null ? unknown : (foldLook[task.status] ?? neutral);
}

export function Chip({ className, icon, children }: { readonly className: string; readonly icon?: IconName; readonly children: ReactNode }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium ${className}`}>
      {icon !== undefined && <Icon name={icon} className="h-3 w-3 shrink-0" />}
      <span className="truncate">{children}</span>
    </span>
  );
}

export interface PopupProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly chips?: ReactNode;
  readonly children: ReactNode;
  readonly onClose: () => void;
}

export function Popup({ title, subtitle, chips, children, onClose }: PopupProps) {
  const heading = useId();

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={heading} className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-black/75 backdrop-blur-[6px]" />
      <section className="relative flex max-h-[86dvh] w-full animate-rise flex-col overflow-hidden rounded-t-[28px] border border-green-400/25 bg-[#050906]/95 shadow-[0_-12px_70px_-24px_rgba(31,242,92,0.75)] sm:max-w-[660px] sm:rounded-[28px]">
        <span aria-hidden="true" className="pointer-events-none absolute -top-24 -left-16 h-56 w-56 rounded-full bg-green-500/[0.14] blur-3xl" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-0 h-px bg-linear-to-r from-transparent via-green-400/60 to-transparent" />
        <span aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-white/15 sm:hidden" />
        <header className="relative flex items-start gap-3.5 border-b border-line-subtle px-5 pt-4 pb-4 sm:px-6 sm:pt-5">
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <h3 id={heading} className="text-[17px] leading-snug font-semibold break-words text-ink">
              {title}
            </h3>
            {subtitle !== undefined && <p className="-mt-1.5 text-[13px] leading-snug break-words text-ink-muted">{subtitle}</p>}
            {chips !== undefined && <div className="flex flex-wrap items-center gap-1.5">{chips}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-white/[0.04] text-ink-muted transition-colors duration-200 ease-ui hover:border-green-400/50 hover:text-green-300"
          >
            <Icon name="cross" className="h-4 w-4" />
          </button>
        </header>
        <div className="relative overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
      </section>
    </div>,
    document.body,
  );
}

export function Thread({ messages, body }: { readonly messages: readonly Message[]; readonly body: (message: Message) => ReactNode }) {
  return (
    <ol className="flex flex-col gap-5">
      {messages.map((message) => (
        <li key={message.id} className="relative flex flex-col gap-2 border-l border-green-400/20 pl-4">
          <span aria-hidden="true" className="absolute top-1 -left-[4.5px] h-2 w-2 rounded-full bg-green-400 shadow-[0_0_8px_2px_rgba(31,242,92,0.6)]" />
          <span className={`flex items-center gap-2 ${text.detail}`}>
            <span className="hud text-[9.5px] text-green-300/80">VENOM</span>
            <time className="tabular text-ink-faint" dateTime={message.created_at}>
              {timeFormat.format(new Date(message.created_at))}
            </time>
          </span>
          <div className="min-w-0 text-[14.5px]">{body(message)}</div>
        </li>
      ))}
    </ol>
  );
}

export function TaskChips({ task, deviceId, devices }: { readonly task: Task | null; readonly deviceId: string; readonly devices: readonly Device[] }) {
  const look = lookOf(task);
  return (
    <>
      <Chip className={look.chip} icon={look.icon}>
        {look.word}
      </Chip>
      {task !== null && (
        <Chip className="border-line bg-white/[0.04] text-ink-muted" icon="laptop">
          {routeTag(task.target_device_id, deviceId, devices).replace(/^On /u, "")}
        </Chip>
      )}
    </>
  );
}

export interface TaskFoldProps {
  readonly task: Task | null;
  readonly request: string;
  readonly messages: readonly Message[];
  readonly said: readonly Message[];
  readonly deviceId: string;
  readonly devices: readonly Device[];
  readonly body: (message: Message) => ReactNode;
}

function Ticks({ steps, ok }: { readonly steps: readonly ChecklistStep[]; readonly ok: boolean }) {
  return (
    <ol className="flex flex-col gap-0.5 rounded-2xl border border-white/8 bg-white/[0.025] px-3.5 py-2">
      {steps.map((step, index) => {
        const finished = ok || step.state === "done";
        return (
          <li key={`${index}-${step.words}`} className="relative flex items-center gap-3 py-1.5">
            {index < steps.length - 1 && <span aria-hidden="true" className={`absolute top-[26px] left-[11px] h-[calc(100%-14px)] w-px ${finished ? "bg-green-400/60" : "bg-white/10"}`} />}
            {finished ? (
              <span className="grid h-[23px] w-[23px] shrink-0 place-items-center rounded-full bg-green-400 text-black shadow-[0_0_14px_-2px_rgba(31,242,92,0.9)]">
                <Icon name="check" className="h-3 w-3" />
              </span>
            ) : (
              <span className="h-[23px] w-[23px] shrink-0 rounded-full border border-white/20" />
            )}
            <span className={`text-[14px] ${finished ? "text-white/60" : "text-white/45"}`}>{step.words}</span>
          </li>
        );
      })}
    </ol>
  );
}

function SaidWhileWorking({ said }: { readonly said: readonly Message[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="hud text-[9.5px] text-ink-faint">You said while I worked</span>
      {said.map((message) => (
        <div key={message.id} className={`flex ${message.speaker === "user" ? "justify-end" : "justify-start"}`}>
          <span className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-[13px] break-words ${message.speaker === "user" ? "bg-white/[0.07] text-ink" : "border border-green-400/25 bg-green-400/[0.06] text-green-100"}`}>{message.text}</span>
        </div>
      ))}
    </div>
  );
}

export function TaskFold({ task, request, messages, said, deviceId, devices, body }: TaskFoldProps) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const look = lookOf(task);
  const title = jobTitle(task, request);
  const answer = answerWords(task);
  const steps = task?.checklist ?? [];

  return (
    <>
      <div className="group relative flex w-full max-w-[640px] items-center gap-3 overflow-hidden rounded-[18px] rounded-tl-md border border-white/[0.07] bg-linear-to-br from-white/[0.06] via-white/[0.02] to-transparent py-3 pr-3 pl-5 shadow-[0_0_34px_-22px_rgba(31,242,92,0.9)] backdrop-blur transition-[border-color] duration-200 ease-ui hover:border-green-400/30">
        <span aria-hidden="true" className={`absolute top-3 bottom-3 left-2 w-[3px] rounded-full ${look.bar}`} />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent via-white/15 to-transparent" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14.5px] font-semibold text-ink">{title}</span>
          {answer !== null && <span className="line-clamp-2 text-[13px] leading-snug text-ink-muted">{answer}</span>}
        </span>
        {task !== null && (
          <Chip className={`hidden shrink-0 sm:inline-flex ${look.chip}`} icon={look.icon}>
            {`${look.word} · ${tookWords(task)}`}
          </Chip>
        )}
        <EyeButton label={`See: ${title}`} onSee={() => setOpen(true)} />
      </div>
      {open && (
        <Popup title={title} subtitle={foldTitle(request)} chips={<TaskChips task={task} deviceId={deviceId} devices={devices} />} onClose={close}>
          <div className="flex flex-col gap-5">
            {steps.length > 0 && <Ticks steps={steps} ok={task?.status === "completed"} />}
            {said.length > 0 && <SaidWhileWorking said={said} />}
            <Thread messages={messages} body={body} />
            {task !== null && (
              <div className="flex flex-wrap gap-1.5">
                <Chip className="border-line bg-white/[0.04] text-ink-muted" icon="play">{`Started ${timeFormat.format(new Date(task.created_at))}`}</Chip>
                <Chip className="border-line bg-white/[0.04] text-ink-muted" icon="check">{`Finished ${timeFormat.format(new Date(task.updated_at))}`}</Chip>
                <Chip className="border-line bg-white/[0.04] text-ink-muted" icon="tap">{`${task.moves} moves`}</Chip>
              </div>
            )}
          </div>
        </Popup>
      )}
    </>
  );
}
