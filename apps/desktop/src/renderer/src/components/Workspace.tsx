import type { Account, ChatDocument, Comprehension, Device, SkippableEffect, Task } from "@venom/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { Job, NewJob, VenomBridge } from "../../../shared/bridge.ts";
import { createConversation, type Scheduler } from "../conversation-store.ts";
import { isAnswering } from "../conversation.ts";
import { isOpen, liveOutput, moveOf, movesOf, taskCount, type TasksState } from "../tasks-state.ts";
import { withBuild, type BuildAnswer, type BuildView } from "../../../shared/build-view.ts";
import { emptyCalendar, type JobCalendar } from "../../../shared/job-calendar.ts";
import { unseenCount } from "../later-state.ts";
import { awakeFor, controllerWords, watcherWords } from "../live-screen.ts";
import { useDevices } from "../use-devices.ts";
import { useHowTos } from "../use-howtos.ts";
import { useLater } from "../use-later.ts";
import { useLiveScreen } from "../use-live-screen.ts";
import { useMemory } from "../use-memory.ts";
import { useAdvisors } from "../use-advisors.ts";
import { useOwnRules } from "../use-own-rules.ts";
import { useSealed } from "../use-sealed.ts";
import { usePower } from "../use-power.ts";
import { heldFor } from "../remote.ts";
import { useRemote } from "../use-remote.ts";
import { useScreenShare } from "../use-screen-share.ts";
import { controlKey, useTasks } from "../use-tasks.ts";
import { Backdrop } from "./Backdrop.tsx";
import { Composer, type Seed } from "./Composer.tsx";
import { ConfirmationGate } from "./ConfirmationGate.tsx";
import { SealedCard } from "./SealedCard.tsx";
import { DevicesPlace } from "./DevicesPlace.tsx";
import { Header } from "./Header.tsx";
import { MemoryPlace } from "./MemoryPlace.tsx";
import { MessageList, type Plans } from "./MessageList.tsx";
import { engineName, ModelsPlace } from "./ModelsPlace.tsx";
import { Rail } from "./Rail.tsx";
import { JobSetup } from "./JobSetup.tsx";
import { JobsPlace } from "./JobsPlace.tsx";
import { ScreenPlace } from "./ScreenPlace.tsx";
import { Sidebar, type PlaceName } from "./Sidebar.tsx";
import { Talk } from "./Talk.tsx";

const screenScheduler: Scheduler = {
  frame: (run) => {
    requestAnimationFrame(() => run());
  },
  later: (run, ms) => {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  },
};

async function heard(answer: Promise<BuildAnswer>): Promise<string | null> {
  const done = await answer.catch(() => null);
  return done === null ? "VENOM could not do that. Try again in a moment." : done.ok ? null : done.reason;
}

function goalsOf(state: TasksState): readonly Task[] {
  return [...state.tasks.values()].filter((task) => task.kind === "goal");
}

function finishedJobs(state: TasksState): readonly Task[] {
  return goalsOf(state)
    .filter((goal) => !isOpen(goal) && goal.moves > 0)
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at))
    .slice(0, 30);
}

function screenJob(state: TasksState): Task | null {
  const goals = goalsOf(state);
  const open = goals.filter(isOpen).sort((left, right) => right.created_at.localeCompare(left.created_at));
  return open[0] ?? [...goals].sort((left, right) => right.updated_at.localeCompare(left.updated_at))[0] ?? null;
}

const jobsAheadMs = 3000;

export interface WorkspaceProps {
  readonly bridge: VenomBridge;
  readonly account: Account;
  readonly device: Device;
}

export function Workspace({ bridge, account, device }: WorkspaceProps) {
  const [conversation] = useState(() => createConversation(bridge, screenScheduler));
  const { store } = conversation;
  const connection = useStore(store, (state) => state.connection);
  const notice = useStore(store, (state) => state.notice);
  const answering = useStore(store, isAnswering);
  const send = useStore(store, (state) => state.send);
  const dismiss = useStore(store, (state) => state.dismiss);
  const devices = useDevices(bridge, device.id, connection);
  const sealed = useSealed(bridge);
  const power = usePower(bridge, connection);
  const advisors = useAdvisors(bridge, connection);
  const rules = useOwnRules(bridge, connection);
  const memory = useMemory(bridge, connection);
  const tasks = useTasks(bridge, connection);
  const later = useLater(bridge, connection);
  const howtos = useHowTos(bridge, connection);
  const [place, setPlace] = useState<PlaceName>("chat");
  const [jobsReady, setJobsReady] = useState(false);
  const [seed, setSeed] = useState<Seed | null>(null);
  const [talking, setTalking] = useState(false);
  const openLink = useCallback((url: string) => void bridge.openLink(url), [bridge]);
  const saveDocument = useCallback((document: ChatDocument) => bridge.saveDocument(document), [bridge]);
  const skillsOf = useCallback(() => bridge.listSkills(), [bridge]);
  const { control, controlling, state, sending, answer, answerMove, loadMoves, stopTask, settings, save } = tasks;
  const messages = useStore(store, (current) => current.messages);
  const plans = useMemo<Plans>(
    () => ({
      tasks: state.tasks,
      deviceId: device.id,
      devices: devices.devices,
      open: state.queue,
      sending,
      discarding: (taskId) => controlling.has(controlKey(taskId, "discard")),
      discard: (taskId) => void control(taskId, { kind: "discard" }),
      starting: (taskId) => controlling.has(controlKey(taskId, "run")),
      run: (taskId) => void control(taskId, { kind: "run" }),
      output: (stepId) => liveOutput(state, stepId),
      answer: (request, decision) => void answer(request, decision),
      moves: (taskId) => movesOf(state, taskId),
      move: (taskId, moveId) => moveOf(state, taskId, moveId),
      loaded: (taskId) => state.loaded.has(taskId),
      stopping: (taskId) => controlling.has(controlKey(taskId, "stop")),
      stop: (taskId) => void stopTask(taskId),
      loadMoves,
      answerMove: (taskId, moveId, decision) => void answerMove(taskId, moveId, decision),
      carryOn: () => void send("continue"),
      say: (words) => void send(words),
      watch: () => setPlace("screen"),
    }),
    [state, device.id, devices.devices, controlling, control, sending, answer, answerMove, loadMoves, stopTask, send],
  );
  const inChat = useMemo(() => new Set(messages.filter((message) => message.kind === "plan" && message.task_id !== null).map((message) => message.task_id)), [messages]);
  const gateQueue = useMemo(() => state.queue.filter((request) => !inChat.has(request.task_id)), [state.queue, inChat]);
  const gateClosed = useMemo(() => state.closed.filter((entry) => !inChat.has(entry.request.task_id)), [state.closed, inChat]);
  const job = useMemo(() => screenJob(state), [state]);
  const jobs = useMemo(() => finishedJobs(state), [state]);
  const [savedJobs, setSavedJobs] = useState<readonly Job[]>([]);
  const loadJobs = useCallback(() => {
    void bridge.listJobs().then(setSavedJobs).catch(() => undefined);
  }, [bridge]);
  useEffect(() => {
    loadJobs();
  }, [loadJobs]);
  const saveJob = useCallback(
    async (input: NewJob): Promise<Job | null> => {
      const saved = await bridge.saveJob(input).catch(() => null);
      loadJobs();
      return saved;
    },
    [bridge, loadJobs],
  );
  const understoodJob = useCallback(
    async (id: string, understanding: Comprehension) => {
      await bridge.understoodJob(id, understanding).catch(() => undefined);
      loadJobs();
    },
    [bridge, loadJobs],
  );
  const startJob = useCallback(
    async (id: string): Promise<string | null> => {
      const started = await bridge.startJob(id).catch(() => null);
      loadJobs();
      return started === null ? "VENOM could not start this job. Try again in a moment." : started.ok ? null : started.reason;
    },
    [bridge, loadJobs],
  );
  const [builds, setBuilds] = useState<readonly BuildView[]>([]);
  useEffect(() => {
    let seen = false;
    const leave = bridge.onBuild((view) => {
      seen = true;
      setBuilds((views) => withBuild(views, view));
    });
    void bridge.builds().then((views) => setBuilds((now) => (seen ? now.reduce(withBuild, [...views]) : views))).catch(() => undefined);
    return leave;
  }, [bridge]);
  const [jobPlan, setJobPlan] = useState<JobCalendar>(emptyCalendar);
  useEffect(() => {
    void bridge.jobPlan().then(setJobPlan).catch(() => undefined);
    return bridge.onJobPlan(setJobPlan);
  }, [bridge]);
  const saveJobPlan = useCallback(
    (plan: JobCalendar) => {
      setJobPlan(plan);
      void bridge.saveJobPlan(plan).catch(() => bridge.jobPlan().then(setJobPlan).catch(() => undefined));
    },
    [bridge],
  );
  const removeJob = useCallback(
    async (id: string) => {
      await bridge.removeJob(id).catch(() => undefined);
      loadJobs();
      void bridge.jobPlan().then(setJobPlan).catch(() => undefined);
    },
    [bridge, loadJobs],
  );
  const lastMove = useCallback((taskId: string) => movesOf(state, taskId).at(-1) ?? null, [state]);
  const doingNow = useCallback((taskId: string) => lastMove(taskId)?.intent ?? null, [lastMove]);
  const askingNow = useCallback((taskId: string) => lastMove(taskId)?.status === "asking", [lastMove]);
  const signals = useMemo(() => ({ waiting: taskCount(state).needsYou, working: goalsOf(state).some(isOpen), later: unseenCount(later.items) }), [state, later.items]);
  const engine = power.power === null ? null : engineName(power.engines, power.power);
  const live = useLiveScreen(bridge, devices.devices, device.id, connection, place === "screen");
  const share = useScreenShare(bridge, devices.devices, device);
  const resume = useCallback(() => void send("continue"), [send]);
  const remote = useRemote(bridge, live, heldFor(job, job === null ? [] : movesOf(state, job.id), live.watching?.id ?? null), resume);
  const self = devices.devices.find((candidate) => candidate.id === device.id) ?? null;
  const workingHere = goalsOf(state).some((goal) => isOpen(goal) && goal.target_device_id === device.id);
  const awake = awakeFor(self, share.watchers.length > 0, workingHere);
  const online = devices.devices.filter((candidate) => candidate.status === "active").length;
  const waiting = (signals.waiting ? 1 : 0) + signals.later;
  const ask = useCallback(
    async (text: string) => {
      setPlace("chat");
      return send(text);
    },
    [send],
  );
  const quick = useCallback((text: string) => {
    setPlace("chat");
    setSeed({ text, at: Date.now() });
  }, []);
  const toggleAsk = useCallback(
    (effect: SkippableEffect) => {
      if (settings !== null) {
        const skip = settings.skip_asking.includes(effect) ? settings.skip_asking.filter((listed) => listed !== effect) : [...settings.skip_asking, effect];
        void save({ ...settings, skip_asking: skip });
      }
    },
    [settings, save],
  );

  useEffect(() => conversation.connect(), [conversation]);

  useEffect(() => {
    if (jobsReady) {
      return;
    }
    const timer = window.setTimeout(() => setJobsReady(true), place === "jobs" ? 0 : jobsAheadMs);
    return () => window.clearTimeout(timer);
  }, [jobsReady, place]);

  useEffect(() => {
    void bridge.keepAwake(awake);
  }, [bridge, awake]);

  return (
    <div className="relative flex h-full">
      <Backdrop />
      <Sidebar current={place} signals={signals} engine={engine} online={connection === "online"} onChoose={setPlace} />
      <div className="flex min-w-0 flex-1 flex-col">
      <Header
        connection={connection}
        deviceCount={devices.devices.length}
        inUse={devices.devices.find((candidate) => candidate.in_use)?.name ?? null}
        waiting={waiting}
        watchedBy={watcherWords(share.watchers)}
        controlledBy={controllerWords(share.controllers)}
        onAsk={ask}
        onWaiting={() => setPlace(signals.waiting || signals.later === 0 ? "chat" : "memory")}
        menu={{
          account,
          rules: rules.rules,
          rulesBusy: rules.busy,
          onAddRule: rules.add,
          onRemoveRule: rules.remove,
          skipped: settings?.skip_asking ?? [],
          saving: tasks.saving,
          failure: rules.failure ?? tasks.failure,
          developer: tasks.developer,
          onToggleAsk: toggleAsk,
          onDrill: tasks.drill,
          onSignOut: () => devices.remove(device.id),
        }}
        halt={tasks.halt}
        onStop={tasks.stop}
      />
      <div className="flex min-h-0 flex-1 gap-4 px-3 pt-0.5 pb-[92px] sm:pr-3 sm:pl-3.5 min-[960px]:pb-2.5">
        <main className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden sm:panel sm:rounded-panel ${place === "chat" ? "flex" : "hidden"}`}>
          <MessageList name={account.name} store={store} devices={devices.devices} deviceId={device.id} plans={plans} onOpenLink={openLink} onSaveDocument={saveDocument} />
          <Composer connection={connection} answering={answering} notice={notice} seed={seed} onSend={send} onDismiss={dismiss} onTalk={device.type === "phone" ? () => setTalking(true) : null} />
        </main>
        {place === "chat" && (
          <Rail devicesOnline={online} engine={engine} answersLeft={power.power?.answers_left ?? null} memories={memory.items.length} working={signals.working} onQuick={quick} />
        )}
        {(jobsReady || place === "memory") && (
          <main className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${place === "memory" ? "flex" : "hidden"}`}>
            <MemoryPlace shown={place === "memory"} state={memory} howtos={howtos} jobs={jobs} later={later} onApplied={() => setPlace("chat")} onOpenLink={openLink} />
          </main>
        )}
        {(jobsReady || place === "jobs") && (
          <main className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${place === "jobs" ? "flex" : "hidden"}`}>
            <JobsPlace
              shown={place === "jobs"}
              jobs={savedJobs}
              tasks={state.tasks}
              plan={jobPlan}
              builds={builds}
              onBuildStop={(id) => void bridge.stopBuild(id)}
              onGuide={(id) => void bridge.openGuide(id)}
              onAdd={(id, words) => heard(bridge.addToBuild(id, words))}
              onIdea={(id, what, yes) => heard(bridge.answerIdea(id, what, yes))}
              onReadPlan={(id) => bridge.buildPlan(id)}
              onFront={(id, front) => void bridge.frontBuild(id, front)}
              onShow={(id) => void bridge.showCover(id)}
              onBuildOpen={(id, what) => void bridge.openBuild(id, what)}
              doing={doingNow}
              asking={askingNow}
              onPlan={saveJobPlan}
              onStart={startJob}
              onStop={(taskId) => void stopTask(taskId)}
              onWatch={() => setPlace("screen")}
              onRemove={(id) => void removeJob(id)}
              onSave={saveJob}
              onUnderstood={understoodJob}
              onExplore={(entry, job, web) => bridge.explore(entry, job, web)}
              onSkills={skillsOf}
              onComprehend={(ask) => bridge.comprehendJob(ask)}
            />
          </main>
        )}
        {place !== "chat" && place !== "jobs" && place !== "memory" && (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {place === "screen" && (
              <ScreenPlace
                task={job}
                moves={job === null ? [] : movesOf(state, job.id)}
                loaded={job !== null && state.loaded.has(job.id)}
                picture={job === null ? null : (state.pictures.get(job.id) ?? null)}
                deviceId={device.id}
                devices={devices.devices}
                live={live}
                remote={remote}
                watched={share.watchers.length > 0}
                using={devices.using}
                onUse={(deviceId) => void devices.use(deviceId)}
                onDevices={() => setPlace("devices")}
                onLoad={loadMoves}
              />
            )}
            {place === "devices" && <DevicesPlace state={devices} />}
            {place === "models" && <ModelsPlace state={power} advisors={advisors} />}
          </main>
        )}
      </div>
      </div>
      {talking && (
        <Talk
          bridge={bridge}
          store={store}
          tasks={tasks}
          computer={live.watching}
          onClose={() => setTalking(false)}
          onType={() => {
            setTalking(false);
            quick("");
          }}
        />
      )}
      {builds.flatMap(({ job, name, ask }) =>
        ask === null ? [] : [<JobSetup key={`${job}:${ask.kind === "get" ? ask.get.name : "setup"}`} title={name} ask={ask} onChoose={(choice) => heard(bridge.chooseBuild(job, choice))} onStop={() => void bridge.stopBuild(job)} />],
      )}
      <SealedCard ask={sealed.ask} onSeal={sealed.seal} />
      <ConfirmationGate
        queue={gateQueue}
        closed={gateClosed}
        deviceId={device.id}
        sending={tasks.sending}
        onAnswer={(request, decision) => void tasks.answer(request, decision)}
        onSeen={tasks.seen}
      />
    </div>
  );
}
