import { stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { BrowserWindow, desktopCapturer, nativeImage, screen as displays, session, type NativeImage } from "electron";
import type { Watched } from "@venom/contracts";
import { watchedText, type SeenVideo } from "./job-reading.ts";
import type { Look, Seen, Sight } from "./workshop-sight.ts";

export interface EyesOptions {
  readonly shrink: (image: NativeImage) => string | null;
  readonly frames: (path: string, count: number) => Promise<SeenVideo | null>;
  readonly watch: (path: string) => Promise<Watched | null>;
}

const partition = "venom-eyes";
const desk = { width: 1280, height: 800 } as const;
const phone = { width: 390, height: 800 } as const;
const screensDown = 3;
const loadMs = 20_000;
const settleMs = 1500;
const momentsSeen = 6;
const troublesTold = 6;
const screenSide = 1600;

const rest = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const within = <T>(work: Promise<T>, ms: number): Promise<T | null> => Promise.race([work, rest(ms).then(() => null)]);
const nothing = (words: string): Seen => ({ words, pictures: [] });

let guarded = false;

function guardPartition(): void {
  if (guarded) {
    return;
  }
  const eyes = session.fromPartition(partition);
  eyes.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  eyes.setPermissionCheckHandler(() => false);
  eyes.on("will-download", (event) => event.preventDefault());
  guarded = true;
}

async function lookAtPage(address: string, wide: boolean, shrink: EyesOptions["shrink"], signal: AbortSignal): Promise<Seen> {
  guardPartition();
  const window = new BrowserWindow({ show: false, ...desk, webPreferences: { offscreen: true, partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true, spellcheck: false } });
  const { webContents } = window;
  const troubles: string[] = [];
  const close = (): void => {
    if (!window.isDestroyed()) {
      window.destroy();
    }
  };
  webContents.setAudioMuted(true);
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  webContents.on("console-message", ({ level, message }) => {
    if (level === "error" && troubles.length < troublesTold) {
      troubles.push(message.slice(0, 300));
    }
  });
  signal.addEventListener("abort", close, { once: true });
  const pictures: string[] = [];
  const capture = async (): Promise<void> => {
    const image = await within(webContents.capturePage(), 5000);
    const picture = image === null ? null : shrink(image);
    if (picture !== null) {
      pictures.push(picture);
    }
  };
  try {
    const failed = await within(webContents.loadURL(address).then(() => "", (error: unknown) => (error instanceof Error ? error.message : "it did not load")), loadMs);
    if (failed !== null && failed !== "") {
      return nothing(`It did not open: ${failed}`);
    }
    webContents.on("will-navigate", (event) => event.preventDefault());
    await rest(settleMs);
    const height = Number(await within(webContents.executeJavaScript("Math.max(document.documentElement?.scrollHeight ?? 0, document.body?.scrollHeight ?? 0)"), 3000)) || desk.height;
    if (!wide) {
      const [across = 0, tall = 0] = (await within(webContents.executeJavaScript("(({ width, height }) => [width, height])(document.documentElement.getBoundingClientRect())"), 3000)) as number[] | null ?? [];
      const fit = Math.min(1, desk.width / Math.max(1, across), desk.height / Math.max(1, tall));
      if (fit < 1) {
        webContents.setZoomFactor(Math.max(0.1, fit));
        await rest(400);
      }
    }
    const downs = wide ? Math.min(screensDown, Math.max(1, Math.ceil(height / desk.height))) : 1;
    for (let down = 0; down < downs; down += 1) {
      if (down > 0) {
        await within(webContents.executeJavaScript(`window.scrollTo({ top: ${down * desk.height}, behavior: "instant" })`), 3000);
        await rest(400);
      }
      await capture();
    }
    if (wide) {
      window.setContentSize(phone.width, phone.height);
      await within(webContents.executeJavaScript('window.scrollTo({ top: 0, behavior: "instant" })'), 3000);
      await rest(600);
      await capture();
    }
    const shown = wide ? `The page is ${height} pixels tall; ${downs === 1 ? "its top" : `the first ${downs} screens`} at ${desk.width} pixels wide, then its top on a phone.` : "";
    return { words: `${shown}${troubles.length === 0 ? "" : ` Errors on the page: ${troubles.join(" | ")}`}`.trim(), pictures };
  } catch {
    return nothing(signal.aborted ? "Stopped while looking." : "VENOM could not look at it.");
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}

async function lookAtScreen(shrink: EyesOptions["shrink"]): Promise<Seen> {
  const display = displays.getPrimaryDisplay();
  const scale = Math.min(1, screenSide / Math.max(display.size.width, display.size.height));
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) } });
  const image = (sources.find((source) => source.display_id === String(display.id)) ?? sources[0])?.thumbnail;
  const picture = image === undefined ? null : shrink(image);
  return picture === null ? nothing("VENOM could not see the screen.") : { words: "This is the screen now.", pictures: [picture] };
}

async function lookAtVideo(path: string, { frames, watch }: EyesOptions): Promise<Seen> {
  const video = await frames(path, momentsSeen);
  if (video === null) {
    return nothing("The video does not open or has no picture. It may be broken or in a format a normal player cannot play.");
  }
  const watched = await watch(path).catch(() => null);
  const moments = video.moments.map(({ at }) => `${at.toFixed(1)} s`).join(", ");
  const length = Number.isFinite(video.seconds) ? `It is ${video.seconds.toFixed(1)} s long.` : "Its length is not written in the file.";
  return { words: `${length} Moments shown: ${moments}. ${watched === null ? "Its sound was not checked." : `Watched whole: ${watchedText(watched).slice(0, 3000)}`}`, pictures: video.moments.map(({ picture }) => picture) };
}

export function eyesOf(options: EyesOptions): Look {
  return async (sight: Sight, signal) => {
    if (sight.kind === "screen") {
      return lookAtScreen(options.shrink);
    }
    if (sight.kind === "page") {
      const wide = sight.address !== null || /\.html?$/iu.test(sight.path ?? "");
      return lookAtPage(sight.address ?? pathToFileURL(sight.path ?? "").href, wide, options.shrink, signal);
    }
    if ((await stat(sight.path).catch(() => null))?.isFile() !== true) {
      return nothing("There is no such file.");
    }
    if (sight.kind === "video") {
      return lookAtVideo(sight.path, options);
    }
    const image = nativeImage.createFromPath(sight.path);
    const { width, height } = image.getSize();
    const picture = options.shrink(image);
    return picture === null ? nothing("The picture does not open. It may be empty or broken.") : { words: `It is ${width} x ${height} pixels.`, pictures: [picture] };
  };
}
