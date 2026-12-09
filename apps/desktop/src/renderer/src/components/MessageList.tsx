import type { ChatDocument, ConfirmDecision, ConfirmRequest, Device, Message, StuckBrain, Task, TaskMove } from "@venom/contracts";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { SaveResult } from "../../../shared/bridge.ts";
import type { ConversationStore } from "../conversation-store.ts";
import { foldTasks, foldTitle, jobTitle, type Fold } from "../chat-folds.ts";
import { arrange, sentFrom, type Answer } from "../conversation.ts";
import { moveAnswerWords } from "../move-words.ts";
import { button, mark, surface, text } from "../ui.ts";
import { DecisionCard, EyeButton, RefuseButton, SlideToConfirm } from "./Decision.tsx";
import { DocumentCard } from "./DocumentCard.tsx";
import { Swoosh } from "./Art.tsx";
import { Emblem } from "./Emblem.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { JobCard } from "./JobCard.tsx";
import { Markdown } from "./Markdown.tsx";
import { PlanCard } from "./PlanCard.tsx";
import { routeTag } from "./StepList.tsx";
import { EngineSwitch, stuckChoices, stuckLook } from "./StuckBrain.tsx";
import { Chip, Popup, TaskFold } from "./TaskFold.tsx";

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const caret = "▍";
const nearBottom = 96;

interface BylineProps {
  readonly mine: boolean;
  readonly time: string | null;
  readonly from?: string | null;
}

function Byline({ mine, time, from = null }: BylineProps) {
  return (
    <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 ${mine ? "justify-end" : ""}`}>
      {from !== null && <span className={`${mark.tag} max-w-full truncate`}>{from}</span>}
      {mine ? (
        <span className="text-[15px] font-bold text-ink">You</span>
      ) : (
        <span className="font-mono text-[12.5px] font-bold tracking-[0.06em] text-green-400 [text-shadow:0_0_8px_rgba(34,229,95,0.6)] light:text-green-200 light:[text-shadow:none]">VENOM</span>
      )}
      {time !== null && (
        <time className="font-mono text-[12.5px] whitespace-nowrap text-ink-muted" dateTime={time}>
          {timeFormat.format(new Date(time))}
        </time>
      )}
      {mine && <Icon name="check" className="h-3.5 w-3.5 text-green-400" />}
    </div>
  );
}

function YouMark() {
  return (
    <span className="glass mt-7 hidden h-12 w-12 shrink-0 place-items-center rounded-full text-ink sm:grid" aria-hidden="true">
      <Icon name="user" className="h-5 w-5" />
    </span>
  );
}

function VenomMark() {
  return (
    <span className="hidden shrink-0 sm:block">
      <Emblem size={48} alive={false} />
    </span>
  );
}

function dayWords(time: string, now: Date): string {
  const date = new Date(time);
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  const when = dayFormat.format(date);
  if (days === 0) {
    return `Today, ${when}`;
  }
  if (days === 1) {
    return `Yesterday, ${when}`;
  }
  return `${weekdayFormat.format(date)}, ${when}`;
}

function dayKey(time: string): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function DayMark({ time }: { readonly time: string }) {
  return (
    <div className="flex justify-center">
      <span className="glass rounded-[12px] px-4 py-1.5 text-[13.5px] font-medium text-ink">{dayWords(time, new Date())}</span>
    </div>
  );
}

function ChatHead() {
  return (
    <header className="relative hidden h-[92px] shrink-0 items-center gap-5 overflow-hidden border-b border-white/[0.06] px-7 sm:flex light:border-[#0b140f]/[0.06]">
      <Swoosh className="absolute right-[-10px] bottom-[-8px] h-[56px] w-[520px]" />
      <Emblem size={64} />
      <span aria-hidden="true" className="h-12 w-px bg-white/[0.1] light:bg-[#0b140f]/[0.1]" />
      <div className="relative flex min-w-0 flex-col">
        <h2 className="text-[24px] leading-tight font-bold text-ink">VENOM</h2>
        <span className="text-[15.5px] text-ink-muted">Your AI Companion</span>
      </div>
      <p className="relative ml-auto hidden self-start pt-6 text-[17px] font-semibold text-ink italic lg:block">Smarter. Faster. Always with you.</p>
    </header>
  );
}

export interface Plans {
  readonly tasks: ReadonlyMap<string, Task>;
  readonly deviceId: string;
  readonly devices: readonly Device[];
  readonly open: readonly ConfirmRequest[];
  readonly sending: ReadonlySet<string>;
  discarding(taskId: string): boolean;
  discard(taskId: string): void;
  starting(taskId: string): boolean;
  run(taskId: string): void;
  output(stepId: string): string | null;
  answer(request: ConfirmRequest, decision: ConfirmDecision): void;
  moves(taskId: string): readonly TaskMove[];
  move(taskId: string, moveId: string): TaskMove | null;
  loaded(taskId: string): boolean;
  stopping(taskId: string): boolean;
  stop(taskId: string): void;
  loadMoves(taskId: string): void;
  answerMove(taskId: string, moveId: string, decision: ConfirmDecision): void;
  carryOn(taskId: string): void;
  say(text: string): void;
  watch(): void;
}

interface MessageItemProps {
  readonly message: Message;
  readonly from: string | null;
  readonly plans: Plans;
  readonly task: Task | undefined;
  readonly job: boolean;
  readonly onOpenLink: (url: string) => void;
  readonly onSaveDocument: (document: ChatDocument) => Promise<SaveResult>;
}

const reportEdge: Partial<Record<Task["status"], string>> = {
  completed: "border-l-4 border-l-status-ok",
  failed: "border-l-4 border-l-status-fail",
  stopped: "border-l-4 border-l-status-fail",
  cancelled: "border-l-4 border-l-status-idle",
};

function answeredWords(task: Task | undefined, stepId: string | null): string {
  const step = task?.plan.find((candidate) => candidate.id === stepId);
  if (step === undefined || task === undefined) {
    return "This question is closed.";
  }
  if (step.status === "running" || step.status === "done" || step.status === "failed") {
    return "You said yes.";
  }
  if (task.status === "cancelled" && step.status === "stopped") {
    return "You said no.";
  }
  if (step.status === "stopped") {
    return "You said yes, then the task was stopped.";
  }
  if (task.status === "stopped") {
    return "Closed, because the task was stopped.";
  }
  return "This question is closed.";
}

function Question({ message, plans, task }: { readonly message: Message; readonly plans: Plans; readonly task: Task | undefined }) {
  if (message.move_id !== null && message.task_id !== null) {
    const move = plans.move(message.task_id, message.move_id);
    return <p className={`mt-2 ${text.support}`}>{move === null && task?.status === "awaiting_confirmation" ? "Type yes or no to answer." : moveAnswerWords(move)}</p>;
  }
  return <p className={`mt-2 ${text.support}`}>{answeredWords(task, message.step_id)}</p>;
}

type BodyProps = Omit<MessageItemProps, "from">;

function VenomBody({ message, plans, task, job, onOpenLink, onSaveDocument }: BodyProps) {
  return (
    <>
      <Markdown source={message.text} onOpenLink={onOpenLink} />
      {message.document !== null && <DocumentCard document={message.document} onOpenLink={onOpenLink} onSave={onSaveDocument} />}
      {message.kind === "plan" && (
        <PlanCard
          task={task}
          deviceId={plans.deviceId}
          devices={plans.devices}
          discarding={message.task_id !== null && plans.discarding(message.task_id)}
          starting={message.task_id !== null && plans.starting(message.task_id)}
          output={plans.output}
          onDiscard={plans.discard}
          onRun={plans.run}
        />
      )}
      {message.kind === "question" && <Question message={message} plans={plans} task={task} />}
      {job && message.task_id !== null && (
        <JobCard
          task={task}
          moves={plans.moves(message.task_id)}
          loaded={plans.loaded(message.task_id)}
          deviceId={plans.deviceId}
          devices={plans.devices}
          stopping={plans.stopping(message.task_id)}
          onLoad={plans.loadMoves}
          onStop={plans.stop}
          onWatch={plans.watch}
        />
      )}
    </>
  );
}

interface Reply {
  readonly busy: boolean;
  answer(decision: ConfirmDecision): void;
}

function openReply(message: Message, plans: Plans, task: Task | undefined): Reply | null {
  if (message.kind !== "question") {
    return null;
  }
  if (message.move_id !== null && message.task_id !== null) {
    const { task_id: taskId, move_id: moveId } = message;
    const move = plans.move(taskId, moveId);
    return move?.status === "asking" && task?.status === "awaiting_confirmation" ? { busy: plans.sending.has(moveId), answer: (decision) => plans.answerMove(taskId, moveId, decision) } : null;
  }
  const request = plans.open.find((candidate) => candidate.step_id === message.step_id);
  return request === undefined ? null : { busy: plans.sending.has(request.step_id), answer: (decision) => plans.answer(request, decision) };
}

function usePopup(): readonly [boolean, () => void, () => void] {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  return [open, show, hide];
}

function PlanDecision({ message, task, plans, onOpenLink }: { readonly message: Message; readonly task: Task; readonly plans: Plans; readonly onOpenLink: (url: string) => void }) {
  const [open, show, hide] = usePopup();
  const starting = plans.starting(task.id);
  const discarding = plans.discarding(task.id);
  const target = plans.devices.find((device) => device.id === task.target_device_id) ?? null;
  const offline = task.target_device_id !== null && target?.status !== "active";
  const title = jobTitle(task, task.request_text);
  const request = foldTitle(task.request_text);
  return (
    <>
      <DecisionCard
        eyebrow="Ready when you are"
        title={title}
        note={offline ? "That computer is offline right now" : null}
        onSee={show}
        details={<p className="-mt-2 line-clamp-2 text-[13px] leading-snug text-ink-muted">{request}</p>}
      >
        <RefuseButton label="Discard plan" icon="trash" busy={starting || discarding} onRefuse={() => plans.discard(task.id)} />
        <SlideToConfirm label="Slide to run" busyLabel={discarding ? "Discarding" : "Starting"} icon="play" busy={starting || discarding} disabled={offline} onConfirm={() => plans.run(task.id)} />
      </DecisionCard>
      {open && (
        <Popup
          title={title}
          subtitle={request}
          chips={
            target !== null && (
              <Chip className="border-line bg-white/[0.04] text-ink-muted" icon="laptop">
                {target.name}
              </Chip>
            )
          }
          onClose={hide}
        >
          <div className="flex flex-col text-[14.5px]">
            <Markdown source={message.text} onOpenLink={onOpenLink} />
            <PlanCard task={task} deviceId={plans.deviceId} devices={plans.devices} discarding={discarding} starting={starting} output={plans.output} onDiscard={plans.discard} onRun={plans.run} actions={false} />
          </div>
        </Popup>
      )}
    </>
  );
}

function QuestionDecision({ message, reply, onOpenLink }: { readonly message: Message; readonly reply: Reply; readonly onOpenLink: (url: string) => void }) {
  const [open, show, hide] = usePopup();
  return (
    <>
      <DecisionCard eyebrow="VENOM asks you" title={message.text} onSee={show}>
        <RefuseButton label="No" icon="cross" busy={reply.busy} onRefuse={() => reply.answer("decline")} />
        <SlideToConfirm label="Slide to say yes" busyLabel="Sending" icon="check" busy={reply.busy} onConfirm={() => reply.answer("approve")} />
      </DecisionCard>
      {open && (
        <Popup title="VENOM asks you" onClose={hide}>
          <div className="text-[14.5px]">
            <Markdown source={message.text} onOpenLink={onOpenLink} />
          </div>
        </Popup>
      )}
    </>
  );
}

interface PauseReason {
  readonly word: string;
  readonly icon: IconName;
}

function pauseReason(task: Task, devices: readonly Device[]): PauseReason {
  const target = devices.find((device) => device.id === task.target_device_id);
  if (target?.locked === true) {
    return { word: "Computer locked", icon: "lock" };
  }
  if (target !== undefined && target.status !== "active") {
    return { word: "Computer away", icon: "cloud" };
  }
  return { word: "Waiting for you", icon: "pause" };
}

function pausedJob(plans: Plans, task: Task | undefined, job: boolean): Task | null {
  if (!job || task === undefined || task.status !== "awaiting_confirmation" || task.asking !== null || !plans.loaded(task.id)) {
    return null;
  }
  return plans.moves(task.id).at(-1)?.status === "asking" ? null : task;
}

function PausedDecision({ message, task, plans, onOpenLink }: { readonly message: Message; readonly task: Task; readonly plans: Plans; readonly onOpenLink: (url: string) => void }) {
  const [open, show, hide] = usePopup();
  const reason = pauseReason(task, plans.devices);
  const busy = plans.stopping(task.id);
  const chips = (
    <>
      <Chip className="border-status-wait/40 bg-status-wait/[0.08] text-status-wait" icon={reason.icon}>
        {reason.word}
      </Chip>
      <Chip className="border-line bg-white/[0.04] text-ink-muted" icon="laptop">
        {routeTag(task.target_device_id, plans.deviceId, plans.devices).replace(/^On /u, "")}
      </Chip>
    </>
  );
  return (
    <>
      <DecisionCard eyebrow="Paused" title="Your turn, buddy" tone="amber" onSee={show} details={chips}>
        <SlideToConfirm label="Slide to carry on" busyLabel="Carrying on" icon="play" tone="amber" busy={busy} onConfirm={() => plans.carryOn(task.id)} />
        <RefuseButton label="Leave it" icon="cross" busy={busy} onRefuse={() => plans.stop(task.id)} />
      </DecisionCard>
      {open && (
        <Popup title={jobTitle(task, task.request_text)} subtitle={foldTitle(task.request_text)} chips={chips} onClose={hide}>
          <div className="flex flex-col gap-3 text-[14.5px]">
            <Markdown source={message.text} onOpenLink={onOpenLink} />
            <p className={text.support}>Slide to carry on, or type continue or leave it in the chat.</p>
          </div>
        </Popup>
      )}
    </>
  );
}

function stuckJob(task: Task | undefined, job: boolean): { readonly task: Task; readonly stuck: StuckBrain; readonly choices: readonly string[] } | null {
  const asking = task?.asking ?? null;
  if (!job || task === undefined || task.status !== "awaiting_confirmation" || asking === null || asking.stuck === null) {
    return null;
  }
  return { task, stuck: asking.stuck, choices: asking.choices };
}

function StuckDecision({ message, job, plans, onOpenLink }: { readonly message: Message; readonly job: NonNullable<ReturnType<typeof stuckJob>>; readonly plans: Plans; readonly onOpenLink: (url: string) => void }) {
  const [open, show, hide] = usePopup();
  const [picked, setPicked] = useState<string | null>(null);
  const { task, stuck } = job;
  const { switching, keep } = stuckChoices(stuck, job.choices);
  const look = stuckLook(stuck);
  const before = stuck.reason === "big_job";
  const busy = picked !== null || plans.stopping(task.id);
  const pick = (choice: string) => {
    setPicked(choice);
    plans.say(choice);
  };
  return (
    <>
      <DecisionCard
        eyebrow={look.eyebrow}
        title={look.title}
        tone="amber"
        onSee={show}
        details={
          <div className="flex w-full flex-col gap-2">
            <EngineSwitch stuck={stuck} />
            {look.why !== null && <p className="text-[12.5px] leading-snug text-ink-muted">{look.why}</p>}
          </div>
        }
      >
        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex sm:min-w-0 sm:flex-1">
            {switching !== null ? (
              <SlideToConfirm label={`Slide to switch to ${stuck.stronger?.name ?? ""}`} busyLabel={look.busy} icon="bolt" tone="amber" busy={busy} onConfirm={() => pick(switching)} />
            ) : (
              <SlideToConfirm label="Slide to keep trying" busyLabel="Trying again" icon="retry" tone="amber" busy={busy} onConfirm={() => pick(keep)} />
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {switching !== null && (
              <button type="button" disabled={busy} onClick={() => pick(keep)} className={`${button.compact} h-14 flex-1 px-4`}>
                <Icon name={look.keepIcon} className={look.keepIcon === "play" ? "h-3.5 w-3.5" : "h-4 w-4"} />
                {keep}
              </button>
            )}
            {!before && <RefuseButton label="Stop" icon="stop" busy={busy} onRefuse={() => plans.stop(task.id)} />}
          </div>
        </div>
      </DecisionCard>
      {open && (
        <Popup title={jobTitle(task, task.request_text)} subtitle={foldTitle(task.request_text)} chips={<EngineSwitch stuck={stuck} />} onClose={hide}>
          <div className="flex flex-col gap-3 text-[14.5px]">
            <Markdown source={message.text} onOpenLink={onOpenLink} />
            <p className={text.support}>Everything I did so far is kept. You can also type your answer in the chat.</p>
          </div>
        </Popup>
      )}
    </>
  );
}

const MessageItem = memo(function MessageItem({ message, from, plans, task, job, onOpenLink, onSaveDocument }: MessageItemProps) {
  const mine = message.speaker === "user";
  const reply = openReply(message, plans, task);
  const waiting = message.kind === "plan" && task?.status === "planned" ? task : null;
  const paused = pausedJob(plans, task, job);
  const stuck = stuckJob(task, job);
  const edge = message.kind === "question" ? "border-l-4 border-l-status-wait" : message.kind === "report" ? (reportEdge[task?.status ?? "completed"] ?? "") : "";
  return (
    <article className={`flex animate-rise gap-3.5 ${mine ? "justify-end" : "justify-start"}`}>
      {!mine && <VenomMark />}
      <div className={`flex min-w-0 flex-col gap-1.5 ${mine ? "max-w-[88%] items-end sm:max-w-[82%]" : "max-w-full flex-1 items-start sm:max-w-[88%]"}`}>
        <Byline mine={mine} time={message.created_at} from={from} />
        {mine ? (
          <p className={`px-[18px] py-3 text-[15.5px] whitespace-pre-wrap break-words text-ink ${surface.bubble}`}>{message.text}</p>
        ) : waiting !== null ? (
          <PlanDecision message={message} task={waiting} plans={plans} onOpenLink={onOpenLink} />
        ) : reply !== null ? (
          <QuestionDecision message={message} reply={reply} onOpenLink={onOpenLink} />
        ) : stuck !== null ? (
          <StuckDecision message={message} job={stuck} plans={plans} onOpenLink={onOpenLink} />
        ) : paused !== null ? (
          <PausedDecision message={message} task={paused} plans={plans} onOpenLink={onOpenLink} />
        ) : job && message.task_id !== null ? (
          <div className="flex w-full max-w-[720px] flex-col">
            <div className={`w-fit max-w-full px-[18px] py-3 text-[15.5px] ${surface.venom}`}>
              <Markdown source={message.text} onOpenLink={onOpenLink} />
            </div>
            <JobCard
              task={task}
              moves={plans.moves(message.task_id)}
              loaded={plans.loaded(message.task_id)}
              deviceId={plans.deviceId}
              devices={plans.devices}
              stopping={plans.stopping(message.task_id)}
              onLoad={plans.loadMoves}
              onStop={plans.stop}
              onWatch={plans.watch}
            />
          </div>
        ) : (
          <div className={`w-fit max-w-full px-[18px] py-3.5 text-[15.5px] ${surface.venom} ${edge}`}>
            <VenomBody message={message} plans={plans} task={task} job={job} onOpenLink={onOpenLink} onSaveDocument={onSaveDocument} />
          </div>
        )}
      </div>
      {mine && <YouMark />}
    </article>
  );
});

interface FoldItemProps {
  readonly fold: Fold;
  readonly plans: Plans;
  readonly jobs: ReadonlySet<string>;
  readonly onOpenLink: (url: string) => void;
  readonly onSaveDocument: (document: ChatDocument) => Promise<SaveResult>;
}

const FoldItem = memo(function FoldItem({ fold, plans, jobs, onOpenLink, onSaveDocument }: FoldItemProps) {
  const { task, request, messages, said } = fold;
  const head = [...messages, ...said].reduce<Message | undefined>((latest, message) => (latest === undefined || message.created_at > latest.created_at ? message : latest), undefined);
  return (
    <article className="flex animate-rise gap-3.5">
      <VenomMark />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5 sm:max-w-[88%]">
        <Byline mine={false} time={head?.created_at ?? null} />
        <TaskFold
          task={task}
          request={request}
          messages={messages}
          said={said}
          deviceId={plans.deviceId}
          devices={plans.devices}
          body={(message) => <VenomBody message={message} plans={plans} task={task ?? undefined} job={jobs.has(message.id)} onOpenLink={onOpenLink} onSaveDocument={onSaveDocument} />}
        />
      </div>
    </article>
  );
});

function FailedAnswer({ failure, retrying, onRetry }: { readonly failure: string; readonly retrying: boolean; readonly onRetry: () => void }) {
  const [open, show, hide] = usePopup();
  return (
    <article className="flex animate-rise gap-3">
      <VenomMark />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <Byline mine={false} time={null} />
        <section
          role="alert"
          className="relative w-full max-w-[560px] overflow-hidden rounded-[22px] rounded-tl-md border border-status-wait/30 bg-linear-to-br from-status-wait/[0.07] via-white/[0.02] to-transparent p-4 shadow-[0_0_40px_-22px_rgba(242,196,109,0.8)]"
        >
          <span aria-hidden="true" className="absolute top-4 bottom-4 left-0 w-[3px] rounded-r-full bg-status-wait shadow-[0_0_12px_2px_rgba(242,196,109,0.55)]" />
          <div className="flex items-center gap-3 pl-1.5">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[15px] font-semibold text-ink">I couldn't answer just now, buddy</span>
              <span className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
                <Icon name="check" className="h-3 w-3 text-green-400" />
                Your message is safe
              </span>
            </div>
            <EyeButton label="What happened" onSee={show} />
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              aria-label="Try again"
              title="Try again"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-linear-to-b from-green-400 to-green-600 text-on-accent shadow-[0_0_24px_-4px_rgba(31,242,92,0.9)] transition-[filter,transform] duration-200 ease-ui hover:brightness-110 active:scale-[0.96] disabled:opacity-70"
            >
              {retrying ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-black/25 border-t-black/80" /> : <Icon name="retry" className="h-5 w-5" />}
            </button>
          </div>
        </section>
      </div>
      {open && (
        <Popup
          title="What happened"
          chips={
            <Chip className="border-status-wait/40 bg-status-wait/[0.08] text-status-wait" icon="pause">
              Not answered
            </Chip>
          }
          onClose={hide}
        >
          <div className="flex flex-col gap-3 text-[14.5px]">
            <p className="text-ink">{failure}</p>
            <p className={text.support}>Tap Try again whenever you like. Your message is kept.</p>
          </div>
        </Popup>
      )}
    </article>
  );
}

interface AnswerItemProps {
  readonly answer: Answer;
  readonly onRetry: (answer: Answer) => Promise<boolean>;
  readonly onOpenLink: (url: string) => void;
}

const AnswerItem = memo(function AnswerItem({ answer, onRetry, onOpenLink }: AnswerItemProps) {
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true);
    if (!(await onRetry(answer))) {
      setRetrying(false);
    }
  }

  if (answer.failure !== null) {
    return <FailedAnswer failure={answer.failure} retrying={retrying} onRetry={() => void retry()} />;
  }

  return (
    <article className="flex gap-3" aria-busy="true">
      <span className="hidden shrink-0 sm:block">
        <Emblem size={48} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <Byline mine={false} time={null} />
        <div className={`max-w-[92%] px-[18px] py-3.5 text-[15.5px] ${surface.venom}`}>
          {answer.text.length === 0 ? (
            <p className="flex items-center gap-2.5 text-[13px] text-green-300">
              <span className="flex gap-1" aria-hidden="true">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-400 [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-400 [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-green-400" />
              </span>
              <span>Thinking</span>
            </p>
          ) : (
            <Markdown source={answer.text + caret} onOpenLink={onOpenLink} />
          )}
        </div>
      </div>
    </article>
  );
});

function Greeting({ name }: { readonly name: string }) {
  const first = name.trim().split(/\s+/)[0] ?? name;
  return (
    <section aria-label="Welcome" className="glass-glow relative flex animate-rise items-center gap-4 overflow-hidden rounded-panel px-5 py-5 sm:px-6">
      <div className="absolute -top-20 -left-10 h-48 w-48 rounded-full bg-green-500/20 blur-3xl" aria-hidden="true" />
      <span className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-green-400/35 bg-green-400/10 text-green-300 shadow-[0_0_26px_-6px_rgba(31,242,92,0.9)]">
        <Icon name="sparkle" className="h-7 w-7" />
      </span>
      <div className="relative flex min-w-0 flex-col">
        <h2 className="text-[24px] font-bold tracking-[-0.02em] text-ink sm:text-[28px]">
          Hello {first} <span aria-hidden="true">👋</span>
        </h2>
        <p className="text-[15px] text-ink-muted">What would you like to do today?</p>
      </div>
    </section>
  );
}

export interface MessageListProps {
  readonly name: string;
  readonly store: StoreApi<ConversationStore>;
  readonly devices: readonly Device[];
  readonly deviceId: string;
  readonly plans: Plans;
  readonly onOpenLink: (url: string) => void;
  readonly onSaveDocument: (document: ChatDocument) => Promise<SaveResult>;
}

export function MessageList({ name, store, devices, deviceId, plans, onOpenLink, onSaveDocument }: MessageListProps) {
  const messages = useStore(store, (state) => state.messages);
  const answers = useStore(store, (state) => state.answers);
  const retry = useStore(store, (state) => state.retry);
  const { placed, loose } = useMemo(() => arrange({ messages, answers }), [messages, answers]);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLOListElement>(null);
  const stuck = useRef(true);
  const [pinned, setPinned] = useState(true);
  const empty = messages.length === 0 && loose.length === 0;
  const [unseen, setUnseen] = useState(false);
  const lastSpoken = messages.findLast((message) => message.speaker === "venom");
  const jobs = useMemo(() => {
    const first = new Map<string, string>();
    for (const message of messages) {
      if (message.kind === "report" && message.task_id !== null && !first.has(message.task_id) && plans.tasks.get(message.task_id)?.kind === "goal") {
        first.set(message.task_id, message.id);
      }
    }
    return new Set(first.values());
  }, [messages, plans.tasks]);
  const folds = useMemo(() => foldTasks(messages, plans.tasks), [messages, plans.tasks]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null) {
      return;
    }
    if (pinned) {
      element.scrollTop = element.scrollHeight;
    } else {
      setUnseen(true);
    }
  }, [messages, answers, plans, pinned]);

  useEffect(() => {
    stuck.current = pinned;
    if (pinned) {
      setUnseen(false);
    }
  }, [pinned]);

  useEffect(() => {
    const element = scroller.current;
    const list = content.current;
    if (empty || element === null || list === null) {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (stuck.current) {
        element.scrollTop = element.scrollHeight;
      }
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [empty]);

  function onScroll() {
    const element = scroller.current;
    if (element !== null) {
      setPinned(element.scrollHeight - element.scrollTop - element.clientHeight < nearBottom);
    }
  }

  function jumpToLatest() {
    const element = scroller.current;
    if (element !== null) {
      element.scrollTop = element.scrollHeight;
    }
    setPinned(true);
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ChatHead />
      <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto">
        {empty && (
          <>
            <div className="mx-auto max-w-[940px] px-1 pt-5 sm:px-6">
              <Greeting name={name} />
            </div>
            <p className={`mx-auto max-w-[940px] px-6 pt-6 text-center ${text.support}`}>Ask VENOM anything, or tell it what to do on any of your devices.</p>
          </>
        )}
        <ol ref={content} className="mx-auto flex max-w-[940px] flex-col gap-5 px-1 py-4 sm:px-6 sm:py-5" aria-label="Conversation">
          {placed.map(({ message, answers: pending }, index) => {
            const task = message.task_id === null ? undefined : plans.tasks.get(message.task_id);
            const folded = folds.heads.get(message.id);
            if (folds.hidden.has(message.id) && pending.length === 0) {
              return null;
            }
            return (
              <li key={message.id} className="flex flex-col gap-5">
                {(index === 0 || dayKey(placed[index - 1]?.message.created_at ?? message.created_at) !== dayKey(message.created_at)) && <DayMark time={message.created_at} />}
                {folds.hidden.has(message.id) ? null : folded !== undefined ? (
                  <FoldItem fold={folded} plans={plans} jobs={jobs} onOpenLink={onOpenLink} onSaveDocument={onSaveDocument} />
                ) : (
                  <MessageItem
                    message={message}
                    from={sentFrom(message, devices, deviceId)}
                    plans={plans}
                    task={task}
                    job={jobs.has(message.id)}
                    onOpenLink={onOpenLink}
                    onSaveDocument={onSaveDocument}
                  />
                )}
                {pending.map((answer) => (
                  <AnswerItem key={answer.requestId} answer={answer} onRetry={retry} onOpenLink={onOpenLink} />
                ))}
              </li>
            );
          })}
          {loose.map((answer) => (
            <li key={answer.requestId}>
              <AnswerItem answer={answer} onRetry={retry} onOpenLink={onOpenLink} />
            </li>
          ))}
        </ol>
      </div>
      {unseen && !pinned && (
        <button
          type="button"
          onClick={jumpToLatest}
          className={`${button.secondary} absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 text-[13px] shadow-overlay`}
        >
          <Icon name="down" />
          <span>New reply</span>
        </button>
      )}
      <div className="sr-only" aria-live="polite">
        {lastSpoken?.text ?? ""}
      </div>
    </div>
  );
}
