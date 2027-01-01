import type {
  Skill,
  TaskStatus,
  WatchMoment,
  WebFound,
  Account,
  Advisor,
  AdvisorAdd,
  AdvisorChange,
  AdvisorList,
  ApiErrorCode,
  BlockerKind,
  ChangeHowTo,
  ChatDocument,
  Comprehension,
  HowTo,
  HowToList,
  KeepTaughtHowTo,
  TaughtHowTo,
  TaughtLine,
  LaterItem,
  LaterList,
  ConfirmationAnswered,
  ConfirmDecision,
  DrillKind,
  SafetySettings,
  StopReceipt,
  Task,
  TaskControl,
  TaskList,
  TaskMove,
  TaskMoves,
  Device,
  DeviceList,
  EngineId,
  EngineList,
  EngineScores,
  GatewayEvent,
  MemoryDraft,
  MemoryItem,
  MemoryList,
  MessageHistory,
  OwnRule,
  OwnRuleList,
  PowerHistory,
  PowerStatus,
  ScreenSecretKind,
  RemoteAction,
  RemoteSpot,
  ScreenSignal,
} from "@venom/contracts";
import type { BuildAnswer, BuildChoice, BuildPaper, BuildPlan, BuildView, CoverAct, CoverShown, KeyStep } from "./build-view.ts";
import type { JobCalendar } from "./job-calendar.ts";

export type ConnectionState = "connecting" | "online" | "offline";

export type AwakeLevel = "none" | "system" | "display";

export type Failure = {
  readonly ok: false;
  readonly code: ApiErrorCode | "network" | "outdated" | "secret_word_mismatch";
  readonly reason: string;
};

export type StepResult = { readonly ok: true } | Failure;

export type SendResult = { readonly ok: true; readonly requestId: string } | Failure;

export type DevicesResult = { readonly ok: true; readonly list: DeviceList } | Failure;

export type EnginesResult = { readonly ok: true; readonly list: EngineList } | Failure;

export type PowerResult = { readonly ok: true; readonly power: PowerStatus } | Failure;

export type PowerHistoryResult = { readonly ok: true; readonly history: PowerHistory } | Failure;

export type PowerScoresResult = { readonly ok: true; readonly scores: EngineScores } | Failure;

export type MemoryResult = { readonly ok: true; readonly list: MemoryList } | Failure;

export type MemoryItemResult = { readonly ok: true; readonly item: MemoryItem } | Failure;

export type LaterResult = { readonly ok: true; readonly list: LaterList } | Failure;

export type AdvisorsResult = { readonly ok: true; readonly list: AdvisorList } | Failure;

export type AdvisorResult = { readonly ok: true; readonly advisor: Advisor } | Failure;

export type OwnRulesResult = { readonly ok: true; readonly list: OwnRuleList } | Failure;

export type OwnRuleResult = { readonly ok: true; readonly rule: OwnRule } | Failure;

export type LaterItemResult = { readonly ok: true; readonly item: LaterItem } | Failure;

export type HowTosResult = { readonly ok: true; readonly list: HowToList } | Failure;

export type HowToResult = { readonly ok: true; readonly howto: HowTo } | Failure;

export type TaughtResult = { readonly ok: true; readonly draft: TaughtHowTo } | Failure;

export type TasksResult = { readonly ok: true; readonly list: TaskList } | Failure;

export type TaskResult = { readonly ok: true; readonly task: Task } | Failure;

export type TaskStopResult = { readonly ok: true; readonly receipt: StopReceipt } | Failure;

export type MovesResult = { readonly ok: true; readonly list: TaskMoves } | Failure;

export type MoveAnswerResult = { readonly ok: true; readonly move: TaskMove } | Failure;

export type AnswerResult = { readonly ok: true; readonly answered: ConfirmationAnswered } | Failure;

export type SafetyResult = { readonly ok: true; readonly settings: SafetySettings } | Failure;

export type SaveResult = { readonly ok: true; readonly saved: string | null } | Failure;

export interface FoundFile {
  readonly name: string;
  readonly path: string;
  readonly kind: "image" | "video" | "doc" | "other";
  readonly bytes: number;
}

export type FindResult = { readonly ok: true; readonly folder: string; readonly files: readonly FoundFile[] } | { readonly ok: false; readonly reason: string };

export interface FileSense {
  readonly name: string;
  readonly kind: FoundFile["kind"];
  readonly parts: string;
  readonly snippet: string;
}

export type ReadResult = { readonly ok: true; readonly sense: FileSense } | { readonly ok: false; readonly reason: string };

export interface SavedFile {
  readonly name: string;
  readonly path: string;
  readonly kind: FoundFile["kind"];
}

export interface SavedLink {
  readonly name: string;
  readonly ref: string;
}

export interface JobRun {
  readonly task_id: string;
  readonly status: TaskStatus;
  readonly percent: number;
}

export interface Job {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly folder: string | null;
  readonly files: readonly SavedFile[];
  readonly notes: readonly string[];
  readonly links: readonly SavedLink[];
  readonly understanding: Comprehension | null;
  readonly tone: number;
  readonly last: JobRun | null;
  readonly created_at: string;
}

export interface NewJob {
  readonly description: string;
  readonly folder: string | null;
  readonly files: readonly SavedFile[];
  readonly notes: readonly string[];
  readonly links: readonly SavedLink[];
  readonly understanding: Comprehension | null;
}

export interface JobLine {
  readonly speaker: "user" | "venom";
  readonly text: string;
}

export type ExploredKind = "video" | "page" | "folder" | "file" | "search";

export interface ExploredSource {
  readonly key: string;
  readonly kind: ExploredKind;
  readonly name: string;
  readonly title: string;
  readonly detail: string;
  readonly ref: string;
  readonly paths: readonly string[];
  readonly moments: readonly WatchMoment[];
  readonly heard: string | null;
  readonly length: string | null;
  readonly found: readonly WebFound[];
}

export type Explored = { readonly ok: true; readonly source: ExploredSource } | { readonly ok: false; readonly reason: string };

export interface JobAsk {
  readonly job: string;
  readonly paths: readonly string[];
  readonly explored: readonly string[];
  readonly notes: readonly string[];
  readonly talk: readonly JobLine[];
}

export type JobUnderstanding = { readonly ok: true; readonly understanding: Comprehension } | Failure;

export interface SealedAsk {
  readonly id: string;
  readonly kind: ScreenSecretKind;
  readonly digits: number | null;
  readonly asking: string;
  readonly place: string;
  readonly device: string;
  readonly until: number;
  readonly seconds: number;
}

export type BlockerStage = "ask" | "fixing" | "handed" | "checking" | "still" | "clear";

export type BlockerAction = "fix" | "reload" | "resume" | "close" | "tuck" | "show";

export interface BlockerView {
  readonly kind: BlockerKind;
  readonly stage: BlockerStage;
  readonly balance: number | null;
}

export interface BlockerHeld {
  readonly kind: BlockerKind;
  readonly balance: number | null;
}

export interface BlockerState {
  readonly shown: BlockerView | null;
  readonly held: BlockerHeld | null;
}

export type HaltView =
  | { readonly kind: "idle" }
  | { readonly kind: "stopping" }
  | { readonly kind: "waiting" }
  | { readonly kind: "local" }
  | { readonly kind: "stopped"; readonly receipt: StopReceipt }
  | { readonly kind: "failed"; readonly reason: string };

export type AuthView =
  | { readonly kind: "loading" }
  | { readonly kind: "signed_out"; readonly notice: string | null }
  | { readonly kind: "signed_in"; readonly account: Account; readonly device: Device };

export interface SignupBridge {
  start(name: string, email: string): Promise<StepResult>;
  verify(code: string): Promise<StepResult>;
  secretWord(secretWord: string, repeated: string): Promise<StepResult>;
}

export interface AttachBridge {
  start(email: string, secretWord: string): Promise<StepResult>;
  confirm(code: string): Promise<StepResult>;
}

export interface Pointing extends RemoteSpot {
  readonly caret: RemoteSpot | null;
}

export interface FrameBridge {
  minimize(): void;
  toggle(): void;
  close(): void;
  maximized(): Promise<boolean>;
  onMaximized(listener: (maximized: boolean) => void): () => void;
}

export type HearResult = { readonly ok: true; readonly text: string } | Failure;

export type SpeakResult = { readonly ok: true; readonly audio: string } | Failure;

export type VoiceCall = "key" | "name";

export interface WakeView {
  readonly name: string | null;
  readonly on: boolean;
  readonly hearing: boolean;
}

export type WakeLearnt = { readonly ok: true } | { readonly ok: false; readonly reason: string };

export type CompanionPlace = "corner" | "crown";

export interface VenomBridge {
  readonly frame?: FrameBridge;
  auth(): Promise<AuthView>;
  onAuth(listener: (view: AuthView) => void): () => void;
  readonly signup: SignupBridge;
  readonly attach: AttachBridge;
  cancelOnboarding(): Promise<void>;
  signOut(): Promise<StepResult>;
  devices(): Promise<DevicesResult>;
  removeDevice(deviceId: string): Promise<StepResult>;
  useDevice(deviceId: string): Promise<StepResult>;
  keepAwake(level: AwakeLevel): Promise<void>;
  engines(): Promise<EnginesResult>;
  power(): Promise<PowerResult>;
  chooseEngine(engine: EngineId): Promise<PowerResult>;
  powerHistory(): Promise<PowerHistoryResult>;
  powerScores(): Promise<PowerScoresResult>;
  addPower(units: number): Promise<PowerResult>;
  memory(): Promise<MemoryResult>;
  saveMemory(draft: MemoryDraft): Promise<MemoryItemResult>;
  editMemory(memoryId: string, draft: MemoryDraft): Promise<MemoryItemResult>;
  forgetMemory(memoryId: string): Promise<StepResult>;
  later(): Promise<LaterResult>;
  laterSeen(itemId: string): Promise<LaterItemResult>;
  laterRemove(itemId: string): Promise<StepResult>;
  advisors(): Promise<AdvisorsResult>;
  addAdvisor(advisor: AdvisorAdd): Promise<AdvisorResult>;
  changeAdvisor(advisorId: string, change: AdvisorChange): Promise<AdvisorResult>;
  removeAdvisor(advisorId: string): Promise<StepResult>;
  ownRules(): Promise<OwnRulesResult>;
  addOwnRule(words: string): Promise<OwnRuleResult>;
  removeOwnRule(ruleId: string): Promise<StepResult>;
  howtos(): Promise<HowTosResult>;
  saveHowTo(taskId: string): Promise<HowToResult>;
  changeHowTo(howtoId: string, change: ChangeHowTo): Promise<HowToResult>;
  noteHowTo(howtoId: string, number: number, note: string | null): Promise<HowToResult>;
  applyHowTo(howtoId: string, stepByStep: boolean): Promise<HowToResult>;
  forgetHowTo(howtoId: string): Promise<StepResult>;
  teachHowTo(said: readonly TaughtLine[], draft: TaughtHowTo | null): Promise<TaughtResult>;
  keepTaughtHowTo(howto: KeepTaughtHowTo): Promise<HowToResult>;
  history(): Promise<MessageHistory>;
  send(text: string, spoken?: boolean): Promise<SendResult>;
  retry(requestId: string): Promise<SendResult>;
  stop(): Promise<void>;
  halt(): Promise<HaltView>;
  onHalt(listener: (view: HaltView) => void): () => void;
  sealed(): Promise<SealedAsk | null>;
  seal(id: string, secret: string | null): Promise<boolean>;
  onSealed(listener: (ask: SealedAsk | null) => void): () => void;
  blocker(): Promise<BlockerState>;
  blockerAct(action: BlockerAction): Promise<void>;
  onBlocker(listener: (state: BlockerState) => void): () => void;
  tasks(): Promise<TasksResult>;
  drill(kind: DrillKind): Promise<TaskResult>;
  taskControl(taskId: string, control: TaskControl): Promise<TaskResult>;
  stopTask(taskId: string): Promise<TaskStopResult>;
  confirm(taskId: string, stepId: string, decision: ConfirmDecision): Promise<AnswerResult>;
  moves(taskId: string): Promise<MovesResult>;
  confirmMove(taskId: string, moveId: string, decision: ConfirmDecision): Promise<MoveAnswerResult>;
  safety(): Promise<SafetyResult>;
  setSafety(settings: SafetySettings): Promise<SafetyResult>;
  developer(): Promise<boolean>;
  openLink(url: string): Promise<void>;
  saveDocument(document: ChatDocument): Promise<SaveResult>;
  findFiles(folder: string): Promise<FindResult>;
  readFile(path: string): Promise<ReadResult>;
  comprehendJob(ask: JobAsk): Promise<JobUnderstanding>;
  explore(entry: string, job: string, web: boolean): Promise<Explored>;
  listSkills(): Promise<readonly Skill[]>;
  listJobs(): Promise<readonly Job[]>;
  saveJob(job: NewJob): Promise<Job>;
  removeJob(id: string): Promise<void>;
  understoodJob(id: string, understanding: Comprehension): Promise<void>;
  startJob(id: string): Promise<BuildAnswer>;
  builds(): Promise<readonly BuildView[]>;
  onBuild(listener: (view: BuildView) => void): () => void;
  stopBuild(id: string): Promise<void>;
  buildKey(id: string, key: string, step: KeyStep): Promise<BuildAnswer>;
  addToBuild(id: string, words: string): Promise<BuildAnswer>;
  answerIdea(id: string, what: string, yes: boolean): Promise<BuildAnswer>;
  buildPlan(id: string): Promise<BuildPlan | null>;
  chooseBuild(id: string, choice: BuildChoice): Promise<BuildAnswer>;
  frontBuild(id: string, front: boolean): Promise<BuildAnswer>;
  openBuild(id: string, what: BuildPaper): Promise<void>;
  showCover(id: string): Promise<void>;
  cover(): Promise<CoverShown | null>;
  onCover(listener: (view: CoverShown | null) => void): () => void;
  coverAct(act: CoverAct): Promise<void>;
  jobPlan(): Promise<JobCalendar>;
  saveJobPlan(plan: JobCalendar): Promise<JobCalendar>;
  onJobPlan(listener: (plan: JobCalendar) => void): () => void;
  openGuide(id: string): Promise<void>;
  closeGuide(back: boolean): Promise<void>;
  guided(): Promise<string | null>;
  onGuided(listener: (id: string | null) => void): () => void;
  screenSignal(toDeviceId: string, sessionId: string, signal: ScreenSignal): Promise<StepResult>;
  remoteSession(deviceId: string, on: boolean): Promise<StepResult>;
  remote(deviceId: string, action: RemoteAction): Promise<StepResult>;
  pointer(): Promise<Pointing | null>;
  companionFit(width: number, height: number, focus: boolean, place: CompanionPlace): Promise<void>;
  companionThrough(through: boolean): Promise<void>;
  onVision(listener: (vision: Vision) => void): () => void;
  hear(audio: string): Promise<HearResult>;
  speak(words: string): Promise<SpeakResult>;
  onVoice(listener: (how: VoiceCall) => void): () => void;
  microphonePage(): Promise<void>;
  wake(): Promise<WakeView>;
  onWake(listener: (view: WakeView) => void): () => void;
  wakeTurn(on: boolean): Promise<WakeView>;
  wakeReady(): Promise<WakeLearnt>;
  wakeLearn(name: string, sounds: readonly Float32Array[]): Promise<WakeLearnt>;
  wakeHear(block: Float32Array): Promise<void>;
  onCompanionShown(listener: (ticket: number) => void): () => void;
  companionDrawn(ticket: number): Promise<void>;
  companionOpen(): Promise<void>;
  companionHide(): Promise<void>;
  connection(): Promise<ConnectionState>;
  onEvent(listener: (event: GatewayEvent) => void): () => void;
  onConnection(listener: (state: ConnectionState) => void): () => void;
}

export type Vision =
  | {
      readonly kind: "screen";
      readonly task: string;
      readonly picture: string;
      readonly width: number;
      readonly height: number;
      readonly aim: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
      readonly label: string | null;
    }
  | { readonly kind: "page"; readonly task: string; readonly place: string; readonly lines: readonly string[] };

export const channels = {
  auth: "venom:auth",
  authChanged: "venom:auth-changed",
  signupStart: "venom:signup-start",
  signupVerify: "venom:signup-verify",
  signupSecretWord: "venom:signup-secret-word",
  attachStart: "venom:attach-start",
  attachConfirm: "venom:attach-confirm",
  cancelOnboarding: "venom:cancel-onboarding",
  signOut: "venom:sign-out",
  devices: "venom:devices",
  removeDevice: "venom:remove-device",
  useDevice: "venom:use-device",
  keepAwake: "venom:keep-awake",
  engines: "venom:engines",
  power: "venom:power",
  chooseEngine: "venom:choose-engine",
  powerHistory: "venom:power-history",
  powerScores: "venom:power-scores",
  addPower: "venom:add-power",
  memory: "venom:memory",
  saveMemory: "venom:save-memory",
  editMemory: "venom:edit-memory",
  forgetMemory: "venom:forget-memory",
  later: "venom:later",
  laterSeen: "venom:later-seen",
  laterRemove: "venom:later-remove",
  advisors: "venom:advisors",
  addAdvisor: "venom:add-advisor",
  changeAdvisor: "venom:change-advisor",
  removeAdvisor: "venom:remove-advisor",
  ownRules: "venom:own-rules",
  addOwnRule: "venom:add-own-rule",
  removeOwnRule: "venom:remove-own-rule",
  howtos: "venom:howtos",
  saveHowTo: "venom:save-howto",
  changeHowTo: "venom:change-howto",
  noteHowTo: "venom:note-howto",
  applyHowTo: "venom:apply-howto",
  forgetHowTo: "venom:forget-howto",
  teachHowTo: "venom:teach-howto",
  keepTaughtHowTo: "venom:keep-taught-howto",
  history: "venom:history",
  send: "venom:send",
  retry: "venom:retry",
  stop: "venom:stop",
  halt: "venom:halt",
  haltChanged: "venom:halt-changed",
  sealed: "venom:sealed",
  seal: "venom:seal",
  sealedChanged: "venom:sealed-changed",
  blocker: "venom:blocker",
  blockerAct: "venom:blocker-act",
  blockerChanged: "venom:blocker-changed",
  tasks: "venom:tasks",
  drill: "venom:drill",
  taskControl: "venom:task-control",
  stopTask: "venom:stop-task",
  confirm: "venom:confirm",
  moves: "venom:moves",
  confirmMove: "venom:confirm-move",
  safety: "venom:safety",
  setSafety: "venom:set-safety",
  developer: "venom:developer",
  openLink: "venom:open-link",
  saveDocument: "venom:save-document",
  findFiles: "venom:find-files",
  readFile: "venom:read-file",
  comprehendJob: "venom:comprehend-job",
  explore: "venom:explore",
  listSkills: "venom:list-skills",
  listJobs: "venom:list-jobs",
  saveJob: "venom:save-job",
  removeJob: "venom:remove-job",
  understoodJob: "venom:understood-job",
  startJob: "venom:start-job",
  builds: "venom:builds",
  buildChanged: "venom:build-changed",
  stopBuild: "venom:stop-build",
  buildKey: "venom:build-key",
  addToBuild: "venom:add-to-build",
  answerIdea: "venom:answer-idea",
  buildPlan: "venom:build-plan",
  chooseBuild: "venom:choose-build",
  frontBuild: "venom:front-build",
  openBuild: "venom:open-build",
  showCover: "venom:show-cover",
  cover: "venom:cover",
  coverChanged: "venom:cover-changed",
  coverAct: "venom:cover-act",
  jobPlan: "venom:job-plan",
  jobPlanChanged: "venom:job-plan-changed",
  openGuide: "venom:open-guide",
  closeGuide: "venom:close-guide",
  guided: "venom:guided",
  guidedChanged: "venom:guided-changed",
  saveJobPlan: "venom:save-job-plan",
  screenSignal: "venom:screen-signal",
  remoteSession: "venom:remote-session",
  remote: "venom:remote",
  pointer: "venom:pointer",
  companionFit: "venom:companion-fit",
  companionThrough: "venom:companion-through",
  vision: "venom:vision",
  hear: "venom:hear",
  speak: "venom:speak",
  voiceCalled: "venom:voice-called",
  microphonePage: "venom:microphone-page",
  wake: "venom:wake",
  wakeChanged: "venom:wake-changed",
  wakeTurn: "venom:wake-turn",
  wakeReady: "venom:wake-ready",
  wakeLearn: "venom:wake-learn",
  wakeHear: "venom:wake-hear",
  companionShown: "venom:companion-shown",
  companionDrawn: "venom:companion-drawn",
  companionOpen: "venom:companion-open",
  companionHide: "venom:companion-hide",
  frameMinimize: "venom:frame-minimize",
  frameToggle: "venom:frame-toggle",
  frameClose: "venom:frame-close",
  frameMaximized: "venom:frame-maximized",
  frameChanged: "venom:frame-changed",
  connection: "venom:connection",
  event: "venom:event",
  connectionChanged: "venom:connection-changed",
} as const;
