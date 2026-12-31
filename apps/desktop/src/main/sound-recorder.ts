import { BrowserWindow, desktopCapturer, screen as displays, session, type Session } from "electron";
import { watchLimits } from "@venom/contracts";
import type { Recorded } from "./workshop-ears.ts";

const partition = "venom-ears";
const place = "https://ears.venom.invalid/";
const graceMs = 15_000;

const capture = `(async (seconds) => {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { max: 5 }, width: { max: 1280 }, height: { max: 800 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  try {
    const sound = stream.getAudioTracks().length > 0;
    const pieces = [];
    const recorder = new MediaRecorder(stream, { mimeType: sound ? "video/webm;codecs=vp8,opus" : "video/webm;codecs=vp8", videoBitsPerSecond: 700000, audioBitsPerSecond: 128000 });
    recorder.addEventListener("dataavailable", ({ data }) => data.size > 0 && pieces.push(data));
    const over = new Promise((done) => recorder.addEventListener("stop", done, { once: true }));
    let peak = 0;
    let power = 0;
    let count = 0;
    let listening = null;
    let clock = 0;
    if (sound) {
      listening = new AudioContext();
      const meter = listening.createAnalyser();
      meter.fftSize = 8192;
      listening.createMediaStreamSource(stream).connect(meter);
      await listening.resume();
      const wave = new Float32Array(meter.fftSize);
      clock = setInterval(() => {
        meter.getFloatTimeDomainData(wave);
        for (const value of wave) {
          peak = Math.max(peak, Math.abs(value));
          power += value * value;
        }
        count += wave.length;
      }, 100);
    }
    recorder.start(1000);
    await new Promise((done) => setTimeout(done, seconds * 1000));
    recorder.stop();
    await over;
    clearInterval(clock);
    await listening?.close();
    const whole = new Blob(pieces, { type: "video/webm" });
    const video = await new Promise((done, fail) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => done(reader.result));
      reader.addEventListener("error", () => fail(reader.error));
      reader.readAsDataURL(whole);
    });
    return { video, sound, peak, level: count === 0 ? 0 : Math.sqrt(power / count) };
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
})`;

let prepared: Session | null = null;

function ears(): Session {
  if (prepared !== null) {
    return prepared;
  }
  const own = session.fromPartition(partition);
  own.protocol.handle("https", () => new Response("<!doctype html><title>VENOM listens</title>", { headers: { "content-type": "text/html" } }));
  own.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === "display-capture" || permission === "media"));
  own.setPermissionCheckHandler((_contents, permission) => permission === "media");
  own.setDisplayMediaRequestHandler(
    (_request, answer) => {
      desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } }).then(
        (sources) => {
          const primary = String(displays.getPrimaryDisplay().id);
          const source = sources.find((candidate) => candidate.display_id === primary) ?? sources[0];
          answer(source === undefined ? {} : { video: source, audio: "loopback" });
        },
        () => answer({}),
      );
    },
    { useSystemPicker: false },
  );
  prepared = own;
  return own;
}

function recordedOf(value: unknown): Recorded | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { video, sound, peak, level } = value as Record<string, unknown>;
  return typeof video === "string" && video.length <= watchLimits.video && typeof sound === "boolean" && typeof peak === "number" && typeof level === "number" ? { video, sound, peak, level } : null;
}

export async function recordNow(seconds: number, signal: AbortSignal): Promise<Recorded | null> {
  const window = new BrowserWindow({ show: false, webPreferences: { session: ears(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required", spellcheck: false } });
  const close = (): void => {
    if (!window.isDestroyed()) {
      window.destroy();
    }
  };
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  signal.addEventListener("abort", close, { once: true });
  let late: NodeJS.Timeout | undefined;
  try {
    await window.loadURL(place);
    const gone = new Promise<null>((resolve) => {
      late = setTimeout(() => resolve(null), seconds * 1000 + graceMs);
      window.once("closed", () => resolve(null));
    });
    return recordedOf(await Promise.race([window.webContents.executeJavaScript(`${capture}(${seconds})`, true), gone]));
  } catch (error) {
    console.warn("[venom] could not record the sound of the computer", error);
    return null;
  } finally {
    clearTimeout(late);
    signal.removeEventListener("abort", close);
    close();
  }
}
