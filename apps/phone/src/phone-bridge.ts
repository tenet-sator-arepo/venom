import { ChatDocument, DrillKind, type DeviceInfo } from "@venom/contracts";
import { Api } from "@desktop/main/api.ts";
import { documentFileName, documentText } from "@desktop/main/documents.ts";
import { GatewayClient } from "@desktop/main/gateway-client.ts";
import { HaltController } from "@desktop/main/halt.ts";
import { Onboarding } from "@desktop/main/onboarding.ts";
import { expiredNotice, removedNotice, SessionManager } from "@desktop/main/session-manager.ts";
import type { AuthView, Failure, SaveResult, VenomBridge, WakeView } from "@desktop/shared/bridge.ts";
import { emptyCalendar } from "@desktop/shared/job-calendar.ts";
import { newPhoneKeys } from "./phone-keys.ts";
import { phoneLink } from "./phone-link.ts";
import { PhoneCredentialStore, type PhoneStorage } from "./phone-store.ts";

export interface PhoneBridgeOptions {
  readonly origin: string;
  readonly storage: PhoneStorage;
  readonly device: DeviceInfo;
}

const noWake: WakeView = { name: null, on: false, hearing: false };
const unreadable: Failure = { ok: false, code: "invalid_request", reason: "VENOM could not read that request." };

function openLink(url: string): void {
  if (!URL.canParse(url)) {
    return;
  }
  const target = new URL(url);
  if (target.protocol === "https:" || target.protocol === "http:") {
    window.open(target.href, "_blank", "noopener,noreferrer");
  }
}

function saveDocument(document: ChatDocument): SaveResult {
  const parsed = ChatDocument.safeParse(document);
  if (!parsed.success) {
    return unreadable;
  }
  const name = documentFileName(parsed.data.title);
  const link = window.document.createElement("a");
  link.href = URL.createObjectURL(new Blob([documentText(parsed.data)], { type: "text/markdown;charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return { ok: true, saved: name };
}

export function createPhoneBridge({ origin, storage, device }: PhoneBridgeOptions): VenomBridge {
  const api = new Api(origin);
  const sessions = new SessionManager({ api, vault: new PhoneCredentialStore(storage), newKeys: newPhoneKeys });
  const gateway = new GatewayClient({
    api,
    link: phoneLink,
    trust: async () => {
      await sessions.ensureKeys();
      return sessions.trust;
    },
  });
  const halt = new HaltController({ send: (stopId) => gateway.halt(stopId), haltLocally: () => 0 });
  const onboarding = new Onboarding({ api, device: () => device, complete: (session) => sessions.signIn(session) });
  let refreshed: string | null = null;

  const follow = (view: AuthView) => {
    const token = sessions.token;
    if (view.kind === "signed_in" && token !== null) {
      gateway.start(token);
    } else {
      gateway.stop();
      refreshed = null;
    }
  };

  sessions.onChange(follow);
  gateway.onState((state) => {
    const view = sessions.view;
    if (state === "online" && view.kind === "signed_in" && refreshed !== view.device.id) {
      refreshed = view.device.id;
      void sessions.refresh();
    }
  });
  gateway.onRevoked((reason) => sessions.forget(reason === "removed" ? removedNotice : expiredNotice));
  void sessions.start();

  return {
    auth: async () => sessions.view,
    onAuth: (listener) => sessions.onChange(listener),
    signup: {
      start: (name, email) => onboarding.startSignup(name, email),
      verify: (code) => onboarding.verifySignup(code),
      secretWord: (secretWord, repeated) => onboarding.chooseSecretWord(secretWord, repeated),
    },
    attach: {
      start: (email, secretWord) => onboarding.startAttach(email, secretWord),
      confirm: (code) => onboarding.confirmAttach(code),
    },
    cancelOnboarding: async () => onboarding.reset(),
    signOut: () => sessions.signOut(),
    devices: () => gateway.devices(),
    removeDevice: (deviceId) => gateway.removeDevice(deviceId),
    useDevice: (deviceId) => gateway.useDevice(deviceId),
    keepAwake: async () => undefined,
    engines: () => gateway.engines(),
    power: () => gateway.power(),
    chooseEngine: (engine) => gateway.chooseEngine(engine),
    powerHistory: () => gateway.powerHistory(),
    powerScores: () => gateway.powerScores(),
    addPower: (units) => gateway.addPower(units),
    memory: () => gateway.memory(),
    saveMemory: (draft) => gateway.saveMemory(draft),
    editMemory: (memoryId, draft) => gateway.editMemory(memoryId, draft),
    forgetMemory: (memoryId) => gateway.forgetMemory(memoryId),
    later: () => gateway.later(),
    laterSeen: (itemId) => gateway.laterSeen(itemId),
    laterRemove: (itemId) => gateway.laterRemove(itemId),
    advisors: () => gateway.advisors(),
    addAdvisor: (advisor) => gateway.addAdvisor(advisor),
    changeAdvisor: (advisorId, change) => gateway.changeAdvisor(advisorId, change),
    removeAdvisor: (advisorId) => gateway.removeAdvisor(advisorId),
    ownRules: () => gateway.ownRules(),
    addOwnRule: (words) => gateway.addOwnRule(words),
    removeOwnRule: (ruleId) => gateway.removeOwnRule(ruleId),
    howtos: () => gateway.howtos(),
    saveHowTo: (taskId) => gateway.saveHowTo(taskId),
    changeHowTo: (howtoId, change) => gateway.changeHowTo(howtoId, change),
    noteHowTo: (howtoId, number, note) => gateway.noteHowTo(howtoId, number, note),
    forgetHowTo: (howtoId) => gateway.forgetHowTo(howtoId),
    applyHowTo: (howtoId, stepByStep) => gateway.applyHowTo(howtoId, stepByStep),
    teachHowTo: (said, draft) => gateway.teachHowTo(said, draft),
    keepTaughtHowTo: (howto) => gateway.keepTaughtHowTo(howto),
    history: () => gateway.history(),
    send: (text, spoken) => gateway.send(text, spoken),
    retry: (requestId) => gateway.retry(requestId),
    stop: async () => {
      if (sessions.view.kind === "signed_in") {
        halt.press();
      }
    },
    halt: async () => halt.view,
    onHalt: (listener) => halt.onChange(listener),
    sealed: async () => null,
    seal: async () => false,
    onSealed: () => () => undefined,
    blocker: async () => ({ shown: null, held: null }),
    blockerAct: async () => undefined,
    onBlocker: () => () => undefined,
    tasks: () => gateway.tasks(),
    drill: async (kind) => {
      const parsed = DrillKind.safeParse(kind);
      return parsed.success ? gateway.drill(parsed.data) : unreadable;
    },
    taskControl: (taskId, control) => gateway.control(taskId, control),
    stopTask: (taskId) => gateway.stopTask(taskId, crypto.randomUUID()),
    confirm: (taskId, stepId, decision) => gateway.confirm(taskId, stepId, decision),
    moves: (taskId) => gateway.moves(taskId),
    confirmMove: (taskId, moveId, decision) => gateway.confirmMove(taskId, moveId, decision),
    safety: () => gateway.safety(),
    setSafety: (settings) => gateway.setSafety(settings),
    developer: async () => false,
    openLink: async (url) => openLink(url),
    saveDocument: async (document) => saveDocument(document),
    findFiles: async () => ({ ok: false, reason: "VENOM finds files on the computer, not from the phone yet." }),
    readFile: async () => ({ ok: false, reason: "VENOM reads files on the computer, not from the phone yet." }),
    comprehendJob: async () => ({ ok: false, code: "invalid_request", reason: "VENOM thinks about jobs on the computer, not from the phone yet." }),
    explore: async () => ({ ok: false, reason: "VENOM explores for jobs on the computer, not from the phone yet." }),
    listSkills: async () => [],
    listJobs: async () => [],
    saveJob: async () => {
      throw new Error("Jobs are saved on the computer, not from the phone yet.");
    },
    removeJob: async () => undefined,
    understoodJob: async () => undefined,
    startJob: async () => ({ ok: false, reason: "VENOM starts saved jobs on the computer, not from the phone yet." }),
    builds: async () => [],
    onBuild: () => () => undefined,
    stopBuild: async () => undefined,
    buildKey: async () => ({ ok: false, reason: "Keys are placed on the computer that builds, not from the phone." }),
    addToBuild: async () => ({ ok: false, reason: "Add to a job on the computer that works on it." }),
    answerIdea: async () => ({ ok: false, reason: "Answer this on the computer that works on the job." }),
    buildPlan: async () => null,
    chooseBuild: async () => ({ ok: false, reason: "Choose this on the computer that works on the job." }),
    frontBuild: async () => ({ ok: false, reason: "Change this on the computer that works on the job." }),
    openBuild: async () => undefined,
    showCover: async () => undefined,
    cover: async () => null,
    onCover: () => () => undefined,
    coverAct: async () => undefined,
    jobPlan: async () => emptyCalendar,
    onJobPlan: () => () => undefined,
    openGuide: async () => undefined,
    closeGuide: async () => undefined,
    guided: async () => null,
    onGuided: () => () => undefined,
    saveJobPlan: async (plan) => plan,
    screenSignal: (toDeviceId, sessionId, signal) => gateway.screenSignal(toDeviceId, sessionId, signal),
    remoteSession: (deviceId, on) => gateway.remoteSession(deviceId, on),
    remote: (deviceId, action) => gateway.remote(deviceId, action),
    pointer: async () => null,
    companionFit: async () => undefined,
    companionThrough: async () => undefined,
    onVision: () => () => undefined,
    hear: (audio) => gateway.hear(audio),
    speak: (words) => gateway.speak(words),
    onVoice: () => () => undefined,
    microphonePage: async () => undefined,
    wake: async () => noWake,
    onWake: () => () => undefined,
    wakeTurn: async () => noWake,
    wakeReady: async () => unreadable,
    wakeLearn: async () => unreadable,
    wakeHear: async () => undefined,
    onCompanionShown: () => () => undefined,
    companionDrawn: async () => undefined,
    companionOpen: async () => undefined,
    companionHide: async () => undefined,
    connection: async () => gateway.state,
    onEvent: (listener) => gateway.onEvent(listener),
    onConnection: (listener) => gateway.onState(listener),
  };
}
