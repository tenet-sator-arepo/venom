import { BrowserWindow, session } from "electron";
import { pathToFileURL } from "node:url";
import { comprehendLimits } from "@venom/contracts";
import { frameTimes, type Moment, type SeenVideo } from "./job-reading.ts";

const framesPartition = "venom-frames";
const frameSide = 960;
const stepMs = 8000;
const wholeMs = 60_000;

const grab = `(async (at, side, limit, waitMs) => {
  const video = document.querySelector("video");
  if (video === null) return null;
  const within = (promise, ms) => Promise.race([promise, new Promise((done) => setTimeout(() => done(false), ms))]);
  video.pause();
  video.muted = true;
  if (video.readyState < 1) {
    const ready = new Promise((done) => {
      video.addEventListener("loadedmetadata", () => done(true), { once: true });
      video.addEventListener("error", () => done(false), { once: true });
    });
    if (!(await within(ready, waitMs))) return null;
  }
  if (video.videoWidth === 0) return null;
  if (at === null) return { seconds: Number.isFinite(video.duration) ? video.duration : -1 };
  const moved = new Promise((done) => {
    video.addEventListener("seeked", () => done(true), { once: true });
    video.currentTime = at;
  });
  if (!(await within(moved, waitMs))) return null;
  await within(new Promise((done) => video.requestVideoFrameCallback(() => done(true))), 1000);
  const scale = Math.min(1, side / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.72, 0.55]) {
    const picture = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (picture.length > 0 && picture.length <= limit) return picture;
  }
  return null;
})`;

let sealed = false;

function sealPartition(): void {
  if (sealed) {
    return;
  }
  const frames = session.fromPartition(framesPartition);
  frames.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  frames.on("will-download", (event) => event.preventDefault());
  sealed = true;
}

function lengthOf(meta: unknown): number | null {
  if (typeof meta !== "object" || meta === null || !("seconds" in meta) || typeof meta.seconds !== "number") {
    return null;
  }
  return meta.seconds;
}

export async function videoFrames(path: string, count: number): Promise<SeenVideo | null> {
  sealPartition();
  const window = new BrowserWindow({
    show: false,
    width: frameSide,
    height: Math.round((frameSide * 9) / 16),
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, partition: framesPartition },
  });
  const contents = window.webContents;
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  const giveUp = setTimeout(() => window.destroy(), wholeMs);
  const moments: Moment[] = [];
  let seconds = -1;
  try {
    await contents.loadURL(pathToFileURL(path).href).catch(() => undefined);
    const run = (at: number | null): Promise<unknown> => contents.executeJavaScript(`${grab}(${JSON.stringify(at)}, ${frameSide}, ${comprehendLimits.picture}, ${stepMs})`);
    const length = lengthOf(await run(null));
    if (length === null) {
      return null;
    }
    seconds = length;
    for (const at of frameTimes(length, count)) {
      const picture = await run(at);
      if (typeof picture === "string") {
        moments.push({ at, picture });
      }
    }
  } catch {
    if (moments.length === 0) {
      return null;
    }
  } finally {
    clearTimeout(giveUp);
    if (!window.isDestroyed()) {
      window.destroy();
    }
  }
  return { seconds: seconds < 0 ? Number.NaN : seconds, moments };
}
