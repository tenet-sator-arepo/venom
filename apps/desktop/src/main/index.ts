import { ChatDocument, Comprehension, comprehendLimits, ConfirmDecision, DrillKind, Id, SafetySettings, screenLimits, type BlockerKind, type RemoteSpot, type SkillSource } from "@venom/contracts";
import { newKeyPair } from "@venom/safety/device";
import { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeImage, net, powerMonitor, powerSaveBlocker, safeStorage, screen as displays, session, shell, type IpcMainInvokeEvent, type NativeImage } from "electron";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { channels, type AuthView, type Pointing, type SaveResult, type VoiceCall } from "../shared/bridge.ts";
import { Api } from "./api.ts";
import { Attention } from "./attention.ts";
import { Beckon } from "./beckon.ts";
import { BlockerController, type FixResult } from "./blocker.ts";
import { Awake, awakeLevel } from "./awake.ts";
import { CompanionController } from "./companion.ts";
import { VenomTray } from "./tray.ts";
import { loadConfig } from "./config.ts";
import { describeThisComputer } from "./device-info.ts";
import { documentFileName, documentText } from "./documents.ts";
import { folderChoices, foundInFolder, jobSource, knownPlaces, readFolderAt, readNamed, scanPixels, understand, wholeVideo, type JobSource } from "./files.ts";
import { openDigestMemory, openWatchMemory, type SavedDigests, type SavedWatches } from "./digest-memory.ts";
import { comprehendLooking, linkSource, readForJob, youtubeLinks, type ReadingTools, type SeenPage } from "./job-reading.ts";
import { explore, exploredFiles, shareRoom, type ExploredFile } from "./explore.ts";
import { videoFrames } from "./video-frames.ts";
import { runOf, startOf } from "./job-start.ts";
import { changeJob, changeRun, dropFromPlan, listJobs as readJobsFile, readPlan, removeJob as removeJobFile, saveJob as saveJobFile, savePlan } from "./jobs-store.ts";
import type { BuildAnswer } from "../shared/build-view.ts";
import type { FindResult, Job, JobAsk, NewJob } from "../shared/bridge.ts";
import { runCommand } from "./commands.ts";
import { JobCover, type CoverWindow } from "./job-cover.ts";
import { JobClock, type ClockState } from "./job-clock.ts";
import { Workshop } from "./workshop.ts";
import { choiceOf } from "./workshop-choices.ts";
import { computerOf } from "./workshop-computer.ts";
import { stageOf } from "./workshop-stage.ts";
import { projectsPlace } from "./workshop-folder.ts";
import { recordNow } from "./sound-recorder.ts";
import { earsOf } from "./workshop-ears.ts";
import { eyesOf } from "./workshop-eyes.ts";
import { handsOf } from "./workshop-hands.ts";
import { gatherSources } from "./workshop-sources.ts";
import { readPage } from "./pages.ts";
import { GatewayClient } from "./gateway-client.ts";
import { HaltController } from "./halt.ts";
import { HandHelper } from "./hand-helper.ts";
import { downloadNames, downloadsBusy, Hands } from "./hands.ts";
import { computerLink } from "./live-link.ts";
import { Onboarding } from "./onboarding.ts";
import { browserHomes, savedPlaces } from "./places.ts";
import { Sealer } from "./sealer.ts";
import { expiredNotice, removedNotice, SessionManager } from "./session-manager.ts";
import { CredentialVault } from "./vault.ts";
import { loadEmbed } from "./wake/model.ts";
import { Wake } from "./wake/wake.ts";
import { rejoinWifi } from "./wifi.ts";

const config = loadConfig();

if (config.profile !== null) {
  app.setPath("userData", `${app.getPath("userData")}-${config.profile}`);
}

const appIcon = join(import.meta.dirname, "../../resources/icon.png");
const handsScript = join(import.meta.dirname, "../../hands/venom-hands.ps1");

app.commandLine.appendSwitch("disable-features", "WebRtcHideLocalIpsWithMdns");

if (process.platform === "win32") {
  app.setAppUserModelId(config.profile === null ? "com.venom.desktop" : `com.venom.desktop.${config.profile}`);
}

const rendererDevUrl = process.env["ELECTRON_RENDERER_URL"];
const rendererFile = join(import.meta.dirname, "../renderer/index.html");
const trustedOrigin = rendererDevUrl === undefined ? "file://" : new URL(rendererDevUrl).origin;
const haltShortcut = "CommandOrControl+Shift+Backspace";
const voiceShortcut = "CommandOrControl+Shift+Space";
const sealedLength = 256;
const unreadable = { ok: false, code: "invalid_request", reason: "VENOM could not read that request." } as const;

const pictureSide = 1280;

async function shrinkPicture(path: string): Promise<string | null> {
  return smaller(nativeImage.createFromPath(path));
}

async function scanPictures(path: string, pages: readonly number[]): Promise<SeenPage[]> {
  const found = await scanPixels(path, pages);
  return found.flatMap(({ page, width, height, bgra }) => {
    const picture = smaller(nativeImage.createFromBitmap(bgra, { width, height }));
    return picture === null ? [] : [{ page, picture }];
  });
}

function smaller(image: NativeImage): string | null {
  if (image.isEmpty()) {
    return null;
  }
  const { width, height } = image.getSize();
  const scale = Math.min(1, pictureSide / Math.max(width, height));
  const small = scale < 1 ? image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: "good" }) : image;
  for (const quality of [82, 64, 46]) {
    const picture = small.toJPEG(quality).toString("base64");
    if (picture.length <= comprehendLimits.picture) {
      return picture;
    }
  }
  return null;
}

function userPlaces(): string[] {
  return knownPlaces([app.getPath("downloads"), app.getPath("documents"), app.getPath("desktop")]);
}

function tellWindow(window: BrowserWindow | null, channel: string, payload: unknown): void {
  if (window?.isDestroyed() === false) {
    window.webContents.send(channel, payload);
  }
}

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(channel, payload);
  }
}

function nativeHandle(window: BrowserWindow): number {
  const handle = window.getNativeWindowHandle();
  return handle.length >= 8 ? Number(handle.readBigUInt64LE(0)) : handle.readUInt32LE(0);
}

function fromRenderer(event: IpcMainInvokeEvent): boolean {
  return (event.senderFrame?.url ?? "").startsWith(trustedOrigin);
}

function handle(channel: string, handler: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!fromRenderer(event)) {
      throw new Error("Refused a request from an untrusted page.");
    }
    return handler(...args);
  });
}

async function openLink(url: unknown): Promise<void> {
  if (typeof url !== "string" || !URL.canParse(url)) {
    return;
  }
  const target = new URL(url);
  if (target.protocol === "https:" || target.protocol === "http:") {
    await shell.openExternal(target.href);
  }
}

function openInNotepad(path: string): void {
  if (process.platform === "win32") {
    spawn("notepad.exe", [path], { detached: true, stdio: "ignore" }).on("error", () => void shell.openPath(path)).unref();
    return;
  }
  void shell.openPath(path);
}

async function saveDocument(document: unknown): Promise<SaveResult> {
  const parsed = ChatDocument.safeParse(document);
  if (!parsed.success) {
    return unreadable;
  }
  const options = {
    title: "Save the document",
    defaultPath: join(app.getPath("documents"), documentFileName(parsed.data.title)),
    filters: [{ name: "Markdown", extensions: ["md"] }],
  };
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const choice = window === undefined ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(window, options);
  if (choice.canceled || choice.filePath === undefined || choice.filePath === "") {
    return { ok: true, saved: null };
  }
  try {
    await writeFile(choice.filePath, documentText(parsed.data), "utf8");
    return { ok: true, saved: basename(choice.filePath) };
  } catch {
    return { ok: false, code: "internal", reason: "VENOM could not save the document there. Choose another folder." };
  }
}

function pointerSpot(caret: RemoteSpot | null): Pointing | null {
  const { x, y } = displays.getCursorScreenPoint();
  const { bounds } = displays.getPrimaryDisplay();
  const across = (x - bounds.x) / bounds.width;
  const down = (y - bounds.y) / bounds.height;
  if (!(across >= 0 && across < 1 && down >= 0 && down < 1)) {
    return null;
  }
  return { x: Math.round(across * 10_000) / 10_000, y: Math.round(down * 10_000) / 10_000, caret };
}

function allowOwnPages(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer, { requestingUrl }) => answer(requestingUrl.startsWith(trustedOrigin)));
  app.on("web-contents-created", (_event, contents) => {
    contents.on("console-message", ({ message }) => {
      if (message.startsWith("[venom microphone]")) {
        console.warn(message);
      }
    });
  });
}

function allowScreenSharing(): void {
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      if (!(request.frame?.url ?? "").startsWith(trustedOrigin)) {
        callback({});
        return;
      }
      desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } }).then(
        (sources) => {
          const primary = String(displays.getPrimaryDisplay().id);
          const source = sources.find((candidate) => candidate.display_id === primary) ?? sources[0];
          callback(source === undefined ? {} : { video: source });
        },
        () => callback({}),
      );
    },
    { useSystemPicker: false },
  );
}

const zoomSteps: Readonly<Record<string, number>> = { "=": 0.5, "+": 0.5, "-": -0.5, "_": -0.5, "0": 0 };

const zoomRange = 3;

let mainWindow: BrowserWindow | null = null;
let companionWindow: BrowserWindow | null = null;
let coverWindow: BrowserWindow | null = null;
let mainChanged: () => void = () => undefined;

const securePreferences = {
  preload: join(import.meta.dirname, "../preload/index.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  backgroundThrottling: false,
} as const;

function loadRenderer(window: BrowserWindow, hash: string): void {
  const page = rendererDevUrl === undefined ? pathToFileURL(rendererFile).href : rendererDevUrl;
  void window.loadURL(hash === "" ? page : `${page}#${hash}`);
}

function createCompanion(): BrowserWindow {
  const window = new BrowserWindow({
    title: "VENOM",
    width: 424,
    height: 200,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    icon: appIcon,
    webPreferences: { ...securePreferences, autoplayPolicy: "no-user-gesture-required" },
  });
  window.setAlwaysOnTop(true, "screen-saver");
  window.setContentProtection(true);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  companionWindow = window;
  loadRenderer(window, "companion");
  return window;
}

function createCover(broken: () => void): CoverWindow {
  const window = new BrowserWindow({
    title: "VENOM",
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    icon: appIcon,
    webPreferences: securePreferences,
  });
  window.setAlwaysOnTop(true, "floating");
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("render-process-gone", broken);
  coverWindow = window;
  loadRenderer(window, "job");
  return window;
}

let guideWindow: BrowserWindow | null = null;
let guidedJob: string | null = null;

function openGuide(job: string): void {
  guidedJob = job;
  if (guideWindow !== null) {
    guideWindow.webContents.send(channels.guidedChanged, job);
    guideWindow.show();
    return;
  }
  const { x, y, width, height } = displays.getDisplayMatching(mainWindow?.getBounds() ?? displays.getPrimaryDisplay().bounds).workArea;
  const size = { width: 640, height: 220 };
  const window = new BrowserWindow({
    ...size,
    title: "VENOM",
    x: Math.round(x + (width - size.width) / 2),
    y: y + height - size.height - 24,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    icon: appIcon,
    webPreferences: securePreferences,
  });
  guideWindow = window;
  window.setAlwaysOnTop(true, "floating");
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.once("ready-to-show", () => window.show());
  window.on("closed", () => {
    guideWindow = null;
    guidedJob = null;
  });
  loadRenderer(window, "guide");
}

function closeGuide(back: boolean): void {
  guideWindow?.close();
  if (back && mainWindow !== null) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }
}

const creditsPage = "https://openrouter.ai/settings/credits";
const keysPage = "https://openrouter.ai/settings/keys";
const itNote = [
  "Hello IT team,",
  "",
  "VENOM, the assistant on my computer, cannot reach openrouter.ai on port 443.",
  "Our network checks secure connections and presents a certificate this computer does not trust, so the connection is refused.",
  "Could you allow openrouter.ai through the inspection, or add our company root certificate to this computer's Windows certificate store?",
  "",
  "Thank you.",
].join("\n");

function createBlocker(): BrowserWindow {
  const window = new BrowserWindow({
    title: "VENOM",
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    icon: appIcon,
    webPreferences: securePreferences,
  });
  window.setAlwaysOnTop(true, "screen-saver");
  window.setContentProtection(true);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  loadRenderer(window, "blocker");
  return window;
}

const blockerSize = { width: 600, height: 720 };

function centerCard(window: BrowserWindow) {
  return {
    isDestroyed: () => window.isDestroyed(),
    show: () => {
      const area = displays.getPrimaryDisplay().workArea;
      const width = Math.min(blockerSize.width, area.width);
      const height = Math.min(blockerSize.height, area.height);
      window.setBounds({ x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height });
      window.show();
      window.focus();
    },
    hide: () => window.hide(),
  };
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    title: config.profile === null ? "VENOM" : `VENOM (${config.profile})`,
    width: 1040,
    height: 760,
    minWidth: 420,
    minHeight: 560,
    show: false,
    backgroundColor: "#020503",
    icon: appIcon,
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    webPreferences: securePreferences,
  });
  mainWindow = window;
  window.on("minimize", () => mainChanged());
  window.on("restore", () => mainChanged());
  window.on("show", () => mainChanged());
  window.on("hide", () => mainChanged());
  window.on("maximize", () => window.webContents.send(channels.frameChanged, true));
  window.on("unmaximize", () => window.webContents.send(channels.frameChanged, false));
  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
    for (const other of BrowserWindow.getAllWindows()) {
      other.destroy();
    }
  });

  window.once("ready-to-show", () => window.show());
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) {
      return;
    }
    const step = zoomSteps[input.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    const level = step === 0 ? 0 : Math.min(zoomRange, Math.max(-zoomRange, window.webContents.getZoomLevel() + step));
    window.webContents.setZoomLevel(level);
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(trustedOrigin)) {
      event.preventDefault();
    }
  });

  loadRenderer(window, "");
  return window;
}

function wire(): void {
  const api = new Api(config.gatewayUrl);
  const vault = new CredentialVault(join(app.getPath("userData"), "device-credential.bin"), {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (plain) => safeStorage.encryptString(plain),
    decrypt: (sealed) => safeStorage.decryptString(sealed),
  });
  const sessions = new SessionManager({ api, vault, newKeys: newKeyPair });
  const gateway = new GatewayClient({
    api,
    link: computerLink,
    trust: async () => {
      await sessions.ensureKeys();
      return sessions.trust;
    },
  });
  const helper = process.platform === "win32" ? new HandHelper({ script: handsScript, log: (line) => console.warn(`[venom hands] ${line}`), stirred: () => hands.stirred() }) : null;
  let screen = false;
  const attention = new Attention({
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    ownFocused: () => BrowserWindow.getFocusedWindow() !== null,
    interrupted: (taskId) => void gateway.interrupted(taskId),
  });
  const sealer = new Sealer({ seconds: screenLimits.sealedSeconds });
  const hands = new Hands({
    trust: () => sessions.trust,
    report: (report) => gateway.report(report),
    output: (chunk) => gateway.output(chunk),
    observed: (report) => gateway.observed(report),
    spotted: (report) => gateway.spotted(report),
    ownWindows: () => BrowserWindow.getAllWindows().map(nativeHandle),
    stepAside: (aside) => {
      companion.stepAside(aside);
      cover.stepAside(aside);
    },
    saw: (vision) => tellWindow(cover.working ? coverWindow : companionWindow, channels.vision, vision),
    lookAfterMoves: true,
    refused: (reason) => console.warn(`[venom] ${reason}`),
    worker: helper,
    watch: attention,
    downloading: () => downloadsBusy(app.getPath("downloads")),
    readPage: (address, signal) => readPage(address, signal),
    readFile: (file) => readNamed(file, userPlaces()),
    downloads: () => downloadNames(app.getPath("downloads")),
    askSecret: (request, signal) => sealer.ask({ ...request, device: hostname() }, signal),
    stirred: (taskId) => void gateway.stirred(taskId),
    places: () => savedPlaces(browserHomes(process.env["LOCALAPPDATA"])),
  });
  const halt = new HaltController({ send: (stopId) => gateway.halt(stopId), haltLocally: () => {
      workshop?.stop();
      return hands.haltAll();
    } });
  let workshop: Workshop | null = null;
  const awake = new Awake(powerSaveBlocker);
  const workshopAwake = new Awake(powerSaveBlocker);
  const device = () => describeThisComputer(config.profile, screen);
  let tray: VenomTray | null = null;
  const companion = new CompanionController({
    create: createCompanion,
    main: () => mainWindow,
    deviceId: () => (sessions.view.kind === "signed_in" ? sessions.view.device.id : null),
    workArea: () => displays.getPrimaryDisplay().workArea,
    mark: (mark, words) => tray?.mark(mark, words),
    shown: (ticket) => companionWindow?.webContents.send(channels.companionShown, ticket),
  });
  const wake = new Wake({
    file: join(app.getPath("userData"), "wake.json"),
    load: () => loadEmbed(join(app.getPath("userData"), "wake-model.onnx"), (address) => net.fetch(address)),
    heard: () => {
      if (sessions.view.kind === "signed_in") {
        companion.call();
        broadcast(channels.voiceCalled, "name" satisfies VoiceCall);
      }
    },
    changed: (view) => {
      broadcast(channels.wakeChanged, view);
      tray?.hearing(view.hearing);
    },
    warn: (words) => console.warn(`[venom] ${words}`),
  });
  const fixBlocker = async (kind: BlockerKind): Promise<FixResult> => {
    switch (kind) {
      case "credit":
        await openLink(creditsPage);
        return "handed";
      case "key":
        await openLink(keysPage);
        return "handed";
      case "company":
        clipboard.writeText(itNote);
        return "handed";
      case "brain":
        return "handed";
      case "offline":
        return (await rejoinWifi()) ? "handed" : "failed";
      case "models": {
        const now = await gateway.power();
        const next = now.ok && now.power.engine === "oracle" ? "turbo" : "oracle";
        return (await gateway.chooseEngine(next)).ok ? "handed" : "failed";
      }
    }
  };
  let goOn: ((job: Job) => Promise<BuildAnswer>) | null = null;
  const savedJob = async (id: string): Promise<Job | undefined> => (await readJobsFile(join(app.getPath("userData"), "jobs.json"))).find((saved) => saved.id === id);
  const blocker = new BlockerController({
    create: () => centerCard(createBlocker()),
    deviceId: () => (sessions.view.kind === "signed_in" ? sessions.view.device.id : null),
    fix: fixBlocker,
    reload: async (id) => ((await savedJob(id)) === undefined ? gateway.reloadBlocker(id) : gateway.askDoctor()),
    resume: async (id) => {
      const job = await savedJob(id);
      return job === undefined ? gateway.resumeBlocker(id) : ((await goOn?.(job))?.ok ?? false);
    },
  });
  const beckon = new Beckon({ window: () => mainWindow, deviceId: () => (sessions.view.kind === "signed_in" ? sessions.view.device.id : null) });
  tray = new VenomTray(appIcon, () => companion.reveal());
  mainChanged = () => {
    companion.mainChanged();
    cover.mainChanged();
  };
  const onboarding = new Onboarding({ api, device, complete: (session) => sessions.signIn(session) });
  let reported: string | null = null;

  const reportLock = (locked: boolean) => {
    const view = sessions.view;
    if (gateway.state === "online" && view.kind === "signed_in") {
      void gateway.reportLock(view.device.id, locked);
    }
  };

  const reportCapabilities = () => {
    const view = sessions.view;
    if (gateway.state === "online" && view.kind === "signed_in") {
      reported = view.device.id;
      void gateway.reportCapabilities(view.device.id, device().capabilities);
    }
  };

  void helper?.start().then(
    (hello) => {
      screen = hello.screen;
      reportCapabilities();
    },
    (error: unknown) => console.warn(`[venom hands] ${error instanceof Error ? error.message : String(error)}`),
  );

  const follow = (view: AuthView) => {
    broadcast(channels.authChanged, view);
    const token = sessions.token;
    if (view.kind === "signed_in" && token !== null) {
      gateway.start(token);
    } else {
      gateway.stop();
      reported = null;
    }
  };

  const jobsFile = join(app.getPath("userData"), "jobs.json");
  const planFile = join(app.getPath("userData"), "job-calendar.json");

  sessions.onChange(follow);
  gateway.onEvent((event) => {
    if (!cover.watch(event)) {
      broadcast(channels.event, event);
      companion.follow(event);
      beckon.follow(event);
    }
    blocker.follow(event);
    attention.follow(event);
    if (event.type === "task" && event.task.kind === "goal" && event.task.status !== "running" && event.task.status !== "awaiting_confirmation") {
      void changeRun(jobsFile, runOf(event.task)).catch(() => undefined);
    }
  });
  blocker.onChange((state) => {
    broadcast(channels.blockerChanged, state);
    companion.blocked(state.held !== null || state.shown !== null);
  });
  gateway.onCommand((frame) => hands.receive(frame));
  halt.onChange((view) => broadcast(channels.haltChanged, view));
  sealer.onChange((ask) => {
    if (cover.sealed(ask !== null)) {
      tellWindow(coverWindow, channels.sealedChanged, ask);
    } else {
      broadcast(channels.sealedChanged, ask);
      beckon.sealed(ask !== null);
    }
  });
  gateway.onState((state) => {
    broadcast(channels.connectionChanged, state);
    const view = sessions.view;
    if (state === "online" && view.kind === "signed_in" && reported !== view.device.id) {
      reportCapabilities();
      void sessions.refresh();
    }
    if (state === "online") {
      reportLock(powerMonitor.getSystemIdleState(1) === "locked");
    }
  });
  powerMonitor.on("lock-screen", () => {
    attention.stop();
    wake.leave(true);
    reportLock(true);
  });
  powerMonitor.on("unlock-screen", () => {
    wake.leave(false);
    reportLock(false);
  });
  gateway.onRevoked((reason) => sessions.forget(reason === "removed" ? removedNotice : expiredNotice));

  handle(channels.auth, () => sessions.view);
  handle(channels.signupStart, (name, email) => onboarding.startSignup(name, email));
  handle(channels.signupVerify, (code) => onboarding.verifySignup(code));
  handle(channels.signupSecretWord, (secretWord, repeated) => onboarding.chooseSecretWord(secretWord, repeated));
  handle(channels.attachStart, (email, secretWord) => onboarding.startAttach(email, secretWord));
  handle(channels.attachConfirm, (code) => onboarding.confirmAttach(code));
  handle(channels.cancelOnboarding, () => onboarding.reset());
  handle(channels.signOut, () => sessions.signOut());
  handle(channels.devices, () => gateway.devices());
  handle(channels.useDevice, (deviceId) => gateway.useDevice(deviceId));
  handle(channels.keepAwake, (level) => {
    const chosen = awakeLevel(level);
    if (chosen !== null) {
      awake.set(chosen);
    }
  });
  handle(channels.removeDevice, (deviceId) => (typeof deviceId === "string" ? gateway.removeDevice(deviceId) : { ok: false, code: "invalid_request", reason: "Unknown device." }));
  handle(channels.engines, () => gateway.engines());
  handle(channels.power, () => gateway.power());
  handle(channels.chooseEngine, (engine) => gateway.chooseEngine(engine));
  handle(channels.powerHistory, () => gateway.powerHistory());
  handle(channels.powerScores, () => gateway.powerScores());
  handle(channels.addPower, (units) => gateway.addPower(units));
  handle(channels.memory, () => gateway.memory());
  handle(channels.saveMemory, (draft) => gateway.saveMemory(draft));
  handle(channels.editMemory, (memoryId, draft) => gateway.editMemory(memoryId, draft));
  handle(channels.forgetMemory, (memoryId) => gateway.forgetMemory(memoryId));
  handle(channels.later, () => gateway.later());
  handle(channels.laterSeen, (itemId) => gateway.laterSeen(itemId));
  handle(channels.laterRemove, (itemId) => gateway.laterRemove(itemId));
  handle(channels.advisors, () => gateway.advisors());
  handle(channels.addAdvisor, (advisor) => gateway.addAdvisor(advisor));
  handle(channels.changeAdvisor, (advisorId, change) => gateway.changeAdvisor(advisorId, change));
  handle(channels.removeAdvisor, (advisorId) => gateway.removeAdvisor(advisorId));
  handle(channels.ownRules, () => gateway.ownRules());
  handle(channels.addOwnRule, (words) => gateway.addOwnRule(words));
  handle(channels.removeOwnRule, (ruleId) => gateway.removeOwnRule(ruleId));
  handle(channels.howtos, () => gateway.howtos());
  handle(channels.saveHowTo, (taskId) => gateway.saveHowTo(taskId));
  handle(channels.changeHowTo, (howtoId, change) => gateway.changeHowTo(howtoId, change));
  handle(channels.noteHowTo, (howtoId, number, note) => gateway.noteHowTo(howtoId, number, note));
  handle(channels.applyHowTo, (howtoId, stepByStep) => gateway.applyHowTo(howtoId, stepByStep));
  handle(channels.forgetHowTo, (howtoId) => gateway.forgetHowTo(howtoId));
  handle(channels.teachHowTo, (said, draft) => gateway.teachHowTo(said, draft));
  handle(channels.keepTaughtHowTo, (howto) => gateway.keepTaughtHowTo(howto));
  handle(channels.history, () => gateway.history());
  handle(channels.send, (text, spoken) => gateway.send(text, spoken === true));
  handle(channels.retry, (requestId) => gateway.retry(requestId));
  handle(channels.stop, () => {
    if (sessions.view.kind === "signed_in") {
      halt.press();
    }
  });
  handle(channels.halt, () => halt.view);
  handle(channels.sealed, () => sealer.view);
  handle(channels.seal, (id, secret) => (typeof id === "string" && (secret === null || (typeof secret === "string" && secret.length <= sealedLength)) ? sealer.answer(id, secret) : false));
  handle(channels.blocker, () => blocker.state);
  handle(channels.blockerAct, (action) => blocker.act(action));
  handle(channels.tasks, async () => {
    const all = await gateway.tasks();
    return all.ok ? { ...all, list: { ...all.list, tasks: all.list.tasks.filter(({ job }) => !job) } } : all;
  });
  handle(channels.drill, (kind) => {
    const parsed = DrillKind.safeParse(kind);
    return parsed.success ? gateway.drill(parsed.data) : unreadable;
  });
  handle(channels.taskControl, (taskId, control) => gateway.control(taskId, control));
  handle(channels.stopTask, (taskId) => {
    const parsed = Id.safeParse(taskId);
    if (!parsed.success) {
      return unreadable;
    }
    hands.haltTask(parsed.data);
    void readJobsFile(jobsFile)
      .then((all) => clock.letGo(all.find((job) => job.last?.task_id === parsed.data)?.id ?? ""))
      .catch(() => undefined);
    return gateway.stopTask(parsed.data, randomUUID());
  });
  handle(channels.confirm, (taskId, stepId, decision) => {
    const parsed = ConfirmDecision.safeParse(decision);
    return parsed.success && typeof taskId === "string" && typeof stepId === "string" ? gateway.confirm(taskId, stepId, parsed.data) : unreadable;
  });
  handle(channels.moves, (taskId) => (typeof taskId === "string" ? gateway.moves(taskId) : unreadable));
  handle(channels.confirmMove, (taskId, moveId, decision) => {
    const parsed = ConfirmDecision.safeParse(decision);
    return parsed.success && typeof taskId === "string" && typeof moveId === "string" ? gateway.confirmMove(taskId, moveId, parsed.data) : unreadable;
  });
  handle(channels.safety, () => gateway.safety());
  handle(channels.setSafety, (settings) => {
    const parsed = SafetySettings.safeParse(settings);
    return parsed.success ? gateway.setSafety(parsed.data) : unreadable;
  });
  handle(channels.developer, () => process.env["VENOM_DEVELOPER"] === "1");
  handle(channels.openLink, (url) => openLink(url));
  handle(channels.saveDocument, (document) => saveDocument(document));
  const findFolder = async (folder: string): Promise<FindResult> => {
    const places = userPlaces();
    const found = await foundInFolder(folder, places);
    if (found.ok) {
      return found;
    }
    const choices = await folderChoices(places);
    if (choices.length === 0) {
      return found;
    }
    const picked = await gateway.resolveFolder(folder, choices.map((choice) => choice.name));
    if (!picked.ok || picked.choice === null) {
      return found;
    }
    const chosen = choices[picked.choice - 1];
    return chosen === undefined ? found : readFolderAt(chosen.path, folder);
  };
  handle(channels.findFiles, (folder) => (typeof folder === "string" ? findFolder(folder) : { ok: false as const, reason: "Tell VENOM which folder to look in." }));
  const explorations = new Map<string, ExploredFile>();
  const kept = { recall: (key: string) => explorations.get(key), keep: (key: string, value: ExploredFile) => void explorations.set(key, value) };
  const readingTools = async (job: string): Promise<{ readonly tools: ReadingTools; readonly save: () => Promise<unknown> }> => {
    const [memory, watched] = await Promise.all([digests(), watches()]);
    return {
      tools: {
        shrink: shrinkPicture,
        scans: scanPictures,
        frames: videoFrames,
        videoData: (path) => wholeVideo(path),
        watch: (name, video) => gateway.watch({ job, name, video }),
        watched,
        learn: (taught, source) => void learnSkill(taught, source),
        readPart: (part) => gateway.readPart(part),
        memory,
      },
      save: () => Promise.all([memory.save(), watched.save()]).catch(() => undefined),
    };
  };
  handle(channels.explore, async (entry, job, web) => {
    if (typeof entry !== "string" || typeof job !== "string" || job.trim() === "") {
      return { ok: false as const, reason: "Write the job first, then tell VENOM what to explore." };
    }
    const asked = job.trim().slice(0, comprehendLimits.job);
    const { tools, save } = await readingTools(asked);
    const explored = await explore(entry, web === true, {
      ...tools,
      readPage: (address) => readPage(address, AbortSignal.timeout(20_000)),
      isFile: async (path) => (await stat(path).catch(() => null))?.isFile() === true,
      fileSource: (path) => jobSource(path, userPlaces()),
      folder: findFolder,
      search: (query) => gateway.searchWeb({ job: asked, query }),
      kept,
    });
    await save();
    return explored;
  });
  handle(channels.listSkills, () => gateway.skills());
  handle(channels.comprehendJob, async (ask) => {
    const input = (ask ?? {}) as Partial<JobAsk>;
    const job = typeof input.job === "string" ? input.job.trim().slice(0, comprehendLimits.job) : "";
    if (job === "") {
      return { ok: false as const, code: "invalid_request" as const, reason: "Tell VENOM what the job is first." };
    }
    const places = userPlaces();
    const paths = Array.isArray(input.paths) ? input.paths.filter((path): path is string => typeof path === "string").slice(0, comprehendLimits.files) : [];
    const readable = (await Promise.all(paths.map((path) => jobSource(path, places)))).filter((source): source is JobSource => source !== null);
    const notes = (Array.isArray(input.notes) ? input.notes : []).filter((note): note is string => typeof note === "string" && note.trim() !== "").map((note) => note.trim().slice(0, comprehendLimits.note)).slice(-comprehendLimits.notes);
    const talk = (Array.isArray(input.talk) ? input.talk : []).filter((line) => (line.speaker === "user" || line.speaker === "venom") && typeof line.text === "string" && line.text.trim() !== "").map((line) => ({ speaker: line.speaker, text: line.text.trim().slice(0, comprehendLimits.said) })).slice(-comprehendLimits.talk);
    const keys = (Array.isArray(input.explored) ? input.explored : []).filter((key): key is string => typeof key === "string");
    const room = shareRoom(readable.length, [...new Set(keys)].filter((key) => kept.recall(key) !== undefined).length);
    const sources = readable.slice(0, room.files);
    const chosen = exploredFiles(keys, kept, room.explored);
    const links = youtubeLinks([job, ...notes].join("\n"))
      .filter((link) => !keys.includes(`link:${link}`))
      .slice(0, Math.max(0, comprehendLimits.files - sources.length - chosen.files.length))
      .map(linkSource);
    const { tools, save } = await readingTools(job);
    const read = await readForJob([...sources, ...links], tools);
    await save();
    return comprehendLooking({ job, files: [...read.files, ...chosen.files], notes, talk }, new Map([...read.parts, ...chosen.parts]), (asked) => gateway.comprehend(asked));
  });
  handle(channels.readFile, (path) => (typeof path === "string" ? understand(path, userPlaces()) : { ok: false as const, reason: "VENOM could not open that file." }));
  let digestMemory: Promise<SavedDigests> | null = null;
  const digests = (): Promise<SavedDigests> => (digestMemory ??= openDigestMemory(join(app.getPath("userData"), "digests.json")));
  const learnSkill = async (taught: string, source: SkillSource): Promise<void> => {
    const learned = await gateway.learnSkill({ taught, source }).catch(() => null);
    console.warn(`[venom skills] ${learned === null ? `could not learn from ${source.title}` : learned.skill === null ? `nothing to learn in ${source.title}` : `${learned.action === "new" ? "learned a new skill" : "added to its skill"}: ${learned.skill.name} (version ${learned.skill.version}, ${learned.skill.sources.length} sources)`}`);
  };
  let watchMemory: Promise<SavedWatches> | null = null;
  const watches = (): Promise<SavedWatches> => (watchMemory ??= openWatchMemory(join(app.getPath("userData"), "watched.json")));
  const onScreen = async (job: Job): Promise<BuildAnswer> => {
    const started = await gateway.startJob(startOf(job));
    if (started.ok) {
      await changeJob(jobsFile, job.id, { last: runOf(started.task) });
    }
    return started.ok ? { ok: true } : { ok: false, reason: started.reason };
  };
  const stage = stageOf({ place: join(app.getPath("userData"), "shown"), openPath: (path) => shell.openPath(path), openPage: (address) => void openLink(address) });
  const cover = new JobCover({
    create: () => createCover(() => cover.broken()),
    main: () => mainWindow,
    workArea: () => displays.getDisplayMatching(mainWindow?.getNormalBounds() ?? displays.getPrimaryDisplay().bounds).workArea,
    hold: (job, on) => builder.hold(job, on),
    stop: (job) => stopHers(job),
    changed: (view) => broadcast(channels.coverChanged, view),
  });
  const stopHers = (job: string): void => void clock.letGo(job).catch(() => undefined).finally(() => builder.stop(job));
  const tones = new Map<string, number>();
  const wantCover = async (job: Job): Promise<BuildAnswer> => {
    cover.want(job.id, job.tone);
    const answer = await builder.press(job);
    if (!answer.ok) {
      cover.unwant(job.id);
    }
    return answer;
  };
  const eyes = eyesOf({
    shrink: smaller,
    frames: videoFrames,
    watch: async (path) => {
      const whole = await wholeVideo(path);
      return whole === null ? null : gateway.watch({ job: "Judge the finished video: what is seen and heard, its rhythm, its words and anything broken.", name: basename(path), video: whole.data });
    },
  });
  const ears = earsOf({ record: recordNow, watch: (asked) => gateway.watch(asked) });
  const useHands = handsOf({
    start: (job) => gateway.startJob(job),
    stop: (task) => gateway.stopTask(task, randomUUID()),
    tasks: async () => {
      const all = await gateway.tasks();
      return all.ok ? all.list.tasks : [];
    },
    follow: (listener) => gateway.onEvent((event) => event.type === "task" && listener(event.task)),
    hear: (listener) => gateway.onEvent((event) => event.type === "message" && listener(event)),
  });
  const builder = new Workshop({
    kept: join(app.getPath("userData"), "builds"),
    projects: projectsPlace((name) => app.getPath(name)),
    setup: (asked, signal) => gateway.setupBuild(asked, signal),
    computer: computerOf(runCommand, app.getPath("home")),
    stage,
    plan: (asked, signal) => gateway.planBuild(asked, signal),
    craft: (asked, signal) => gateway.craft(asked, signal),
    doctor: () => gateway.askDoctor(),
    blocked: (job, ill) => blocker.hold(job, ill),
    run: runCommand,
    gather: async (job) => {
      const { tools, save } = await readingTools(job.description.slice(0, comprehendLimits.job));
      const gathered = await gatherSources(job, { reading: tools, file: (path) => jobSource(path, userPlaces()), page: (address) => readPage(address, AbortSignal.timeout(20_000)) });
      await save();
      return gathered;
    },
    errand: onScreen,
    look: (sight, signal) => (sight.kind === "screen" ? cover.unseen(() => eyes(sight, signal)) : eyes(sight, signal)),
    listen: (wanted, signal) => cover.unseen(() => ears(wanted, signal)),
    hands: (errand, signal) => cover.behind(() => useHands(errand, signal)),
    openPage: (address) => void openLink(address),
    openText: (path) => void openInNotepad(path),
    openFolder: (path) => void shell.openPath(path),
    changed: (view) => {
      broadcast(channels.buildChanged, view);
      cover.follow(view, tones.get(view.job) ?? 0);
    },
    working: (on) => workshopAwake.set(on ? "system" : "none"),
  });
  workshop = builder;
  const beginJob = (job: Job): Promise<BuildAnswer> => {
    tones.set(job.id, job.tone);
    return job.last === null ? builder.start(job) : onScreen(job);
  };
  goOn = wantCover;
  const jobOf = async (id: string): Promise<Job | undefined> => (await readJobsFile(jobsFile)).find((saved) => saved.id === id);
  const stateOf = async (id: string): Promise<ClockState> => {
    const job = await jobOf(id);
    if (job === undefined) {
      return "gone";
    }
    if (job.last !== null) {
      const { status } = job.last;
      return status === "completed" ? "done" : status === "running" || status === "awaiting_confirmation" ? "working" : "idle";
    }
    const state = await builder.state(id);
    return state === null || state === "stopped" || state === "ready" ? "idle" : state === "planning" || state === "building" ? "working" : state === "done" ? "done" : "waiting";
  };
  const queueRested = readPlan(planFile, jobsFile)
    .then((calendar) => (calendar.going ? savePlan(planFile, { ...calendar, going: false }, jobsFile) : calendar))
    .catch((error: unknown) => console.error("[venom] the queue could not be put to rest", error));
  const calendarNow = async () => {
    await queueRested;
    return readPlan(planFile, jobsFile);
  };
  const clock = new JobClock({
    calendar: calendarNow,
    change: async (calendar) => broadcast(channels.jobPlanChanged, await savePlan(planFile, calendar, jobsFile)),
    state: stateOf,
    ready: async (id) => sessions.view.kind === "signed_in" && !builder.busy && (await jobOf(id)) !== undefined,
    tell: async (id, until) => {
      const job = await jobOf(id);
      const build = (await builder.views()).find((view) => view.job === id) ?? null;
      return job === undefined ? "gone" : cover.tell(build?.name ?? job.title, job.tone, build, until);
    },
    begin: async (id, by) => {
      const job = sessions.view.kind === "signed_in" ? await jobOf(id) : undefined;
      if (job === undefined) {
        return { ok: false, reason: "That job cannot start now." };
      }
      if (!builder.busy) {
        cover.plan(id, by);
      }
      return beginJob(job);
    },
    stop: async (id) => {
      const job = await jobOf(id);
      if (job?.last == null) {
        builder.stop(id);
      } else {
        await gateway.stopTask(job.last.task_id, randomUUID());
      }
    },
  });
  clock.start();
  handle(channels.listJobs, () => readJobsFile(jobsFile));
  handle(channels.saveJob, (job) => {
    const input = (job ?? {}) as Partial<NewJob>;
    const understanding = Comprehension.safeParse(input.understanding);
    return saveJobFile(jobsFile, {
      description: typeof input.description === "string" ? input.description : "",
      folder: typeof input.folder === "string" ? input.folder : null,
      files: Array.isArray(input.files) ? input.files : [],
      notes: Array.isArray(input.notes) ? input.notes.filter((note): note is string => typeof note === "string") : [],
      links: Array.isArray(input.links) ? input.links : [],
      understanding: understanding.success ? understanding.data : null,
    });
  });
  handle(channels.removeJob, async (id) => {
    if (typeof id === "string") {
      await removeJobFile(jobsFile, id);
      await dropFromPlan(planFile, id, jobsFile);
      await builder.forget(id);
      cover.forget(id);
    }
  });
  handle(channels.understoodJob, async (id, understanding) => {
    const read = Comprehension.safeParse(understanding);
    if (typeof id === "string" && read.success) {
      await changeJob(jobsFile, id, { understanding: read.data });
    }
  });
  handle(channels.startJob, async (id) => {
    const job = (await readJobsFile(jobsFile)).find((saved) => saved.id === id);
    if (job === undefined) {
      return { ok: false as const, reason: "That job is no longer saved." };
    }
    return job.last === null ? wantCover(job) : onScreen(job);
  });
  handle(channels.builds, () => builder.views());
  handle(channels.stopBuild, (id) => (typeof id === "string" ? stopHers(id) : undefined));
  handle(channels.buildKey, async (id, key, step) => {
    const job = (await readJobsFile(jobsFile)).find((saved) => saved.id === id);
    return job === undefined || typeof key !== "string" || (step !== "page" && step !== "place" && step !== "finished") ? { ok: false as const, reason: "That job is no longer saved." } : builder.key(job, key, step);
  });
  handle(channels.addToBuild, async (id, words) => {
    const job = (await readJobsFile(jobsFile)).find((saved) => saved.id === id);
    return job === undefined || typeof words !== "string" ? { ok: false as const, reason: "That job is no longer saved." } : builder.add(job, words);
  });
  handle(channels.answerIdea, async (id, what, yes) => {
    const job = (await readJobsFile(jobsFile)).find((saved) => saved.id === id);
    return job === undefined || typeof what !== "string" ? { ok: false as const, reason: "That job is no longer saved." } : builder.answer(job, what, yes === true);
  });
  handle(channels.buildPlan, (id) => (typeof id === "string" ? builder.plan(id) : null));
  handle(channels.chooseBuild, (id, choice) => (typeof id === "string" ? builder.choose(id, choiceOf(choice)) : { ok: false as const, reason: "That job is no longer saved." }));
  handle(channels.frontBuild, (id, front) => (typeof id === "string" ? builder.front(id, front === true) : { ok: false as const, reason: "That job is no longer saved." }));
  handle(channels.openBuild, (id, what) => (typeof id === "string" && (what === "folder" || what === "plan" || what === "remarks") ? builder.open(id, what) : undefined));
  handle(channels.showCover, async (id) => {
    const job = typeof id === "string" ? await jobOf(id) : undefined;
    if (job !== undefined && (await builder.state(job.id)) === "building") {
      cover.want(job.id, job.tone);
    }
  });
  handle(channels.cover, () => cover.view);
  handle(channels.coverAct, (act) => cover.act(act));
  handle(channels.jobPlan, calendarNow);
  handle(channels.saveJobPlan, async (plan) => {
    const kept = await savePlan(planFile, plan, jobsFile);
    cover.dismiss();
    void clock.tick().catch(() => undefined);
    return kept;
  });
  handle(channels.openGuide, (id) => (typeof id === "string" ? openGuide(id) : undefined));
  handle(channels.closeGuide, (back) => closeGuide(back === true));
  handle(channels.guided, () => guidedJob);
  handle(channels.screenSignal, (toDeviceId, sessionId, signal) => gateway.screenSignal(toDeviceId, sessionId, signal));
  handle(channels.remoteSession, (deviceId, on) => gateway.remoteSession(deviceId, on));
  handle(channels.remote, (deviceId, action) => gateway.remote(deviceId, action));
  handle(channels.pointer, () => pointerSpot(hands.caret));
  handle(channels.companionFit, (width, height, focus, place) => companion.fit(width, height, focus, place));
  handle(channels.companionThrough, (through) => companion.through(through === true));
  handle(channels.companionDrawn, (ticket) => companion.drawn(ticket));
  handle(channels.companionOpen, () => companion.open());
  handle(channels.companionHide, () => companion.tuck());
  handle(channels.frameMinimize, () => mainWindow?.minimize());
  handle(channels.frameToggle, () => (mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow?.maximize()));
  handle(channels.frameClose, () => mainWindow?.close());
  handle(channels.frameMaximized, () => mainWindow?.isMaximized() ?? false);

  if (!globalShortcut.register(haltShortcut, () => {
    if (sessions.view.kind === "signed_in") {
      halt.press();
    }
  })) {
    console.warn(`[venom] the stop shortcut ${haltShortcut} is taken by another app; use the Stop switch instead`);
  }
  if (!globalShortcut.register(voiceShortcut, () => {
    if (sessions.view.kind === "signed_in") {
      companion.call();
      broadcast(channels.voiceCalled, "key" satisfies VoiceCall);
    }
  })) {
    console.warn(`[venom] the voice shortcut ${voiceShortcut} is taken by another app`);
  }
  handle(channels.microphonePage, () => shell.openExternal("ms-settings:privacy-microphone"));
  handle(channels.wake, () => wake.view);
  handle(channels.wakeTurn, (on) => wake.turn(on === true));
  handle(channels.wakeReady, () => wake.ready());
  handle(channels.wakeLearn, (name, sounds) => wake.learn(String(name), sounds));
  handle(channels.wakeHear, (block) => wake.hear(block));
  handle(channels.hear, (audio) => gateway.hear(audio));
  handle(channels.speak, (words) => gateway.speak(words));
  handle(channels.connection, () => gateway.state);

  app.on("before-quit", () => {
    companion.close();
    blocker.close();
    cover.close();
    tray?.destroy();
    awake.set("none");
    clock.close();
    builder.stop();
    stage.end();
    workshopAwake.set("none");
    attention.stop();
    halt.close();
    sealer.close();
    gateway.stop();
    helper?.stop();
  });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  void sessions.start();
  companion.start();
  void wake.start();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = mainWindow;
    if (window !== null) {
      if (window.isMinimized()) {
        window.restore();
      }
      window.focus();
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  void app.whenReady().then(() => {
    allowScreenSharing();
    allowOwnPages();
    wire();
    createWindow();
    app.on("activate", () => {
      if (mainWindow === null) {
        createWindow();
      }
    });
  });
}
