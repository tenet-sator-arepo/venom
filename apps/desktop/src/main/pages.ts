import { screenLimits } from "@venom/contracts";
import { BrowserWindow, session, type DownloadItem, type Event, type Session, type WebContents } from "electron";
import type { FileRead } from "./files.ts";
import { pageAddress, pageRead, privateHost, unreadPage, type SeenPage } from "./page-text.ts";

export interface PageOptions {
  readonly longestMs?: number;
  readonly settledMs?: number;
  readonly everyMs?: number;
  readonly blocked?: (address: string) => boolean;
}

const fullPage = 300;
const unneeded = new Set(["image", "media", "font", "object", "ping", "cspReport"]);
const look = `(() => {
  const links = [...document.querySelectorAll("a[href]")].slice(0, 400).map((link) => ({ words: (link.innerText || link.getAttribute("aria-label") || "").trim(), address: link.href }));
  return { title: document.title, text: document.body ? document.body.innerText : "", links, ready: document.readyState === "complete" };
})()`;

let quiet: Session | null = null;
let blockedNow: (address: string) => boolean = privateHost;

function quietSession(): Session {
  if (quiet === null) {
    quiet = session.fromPartition("venom-pages");
    quiet.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    quiet.setPermissionCheckHandler(() => false);
    quiet.webRequest.onBeforeRequest(({ url, resourceType }, answer) => answer({ cancel: unneeded.has(resourceType) || !/^(?:https?|data|blob):/i.test(url) || blockedNow(url) }));
  }
  return quiet;
}

export async function readPage(asked: string, signal: AbortSignal, { longestMs = 10_000, settledMs = 500, everyMs = 120, blocked = privateHost }: PageOptions = {}): Promise<FileRead> {
  const address = pageAddress(asked);
  if (address === null || blocked(address)) {
    return unreadPage(asked, "it is not a page VENOM reads this way");
  }
  blockedNow = blocked;
  const quietly = quietSession();
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 1600,
    webPreferences: { session: quietly, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false, disableDialogs: true, images: false },
  });
  const { webContents } = window;
  webContents.setAudioMuted(true);
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  let status = 0;
  let trouble: string | null = null;
  webContents.on("did-navigate", (_event, _url, code) => {
    status = code;
  });
  webContents.on("did-fail-load", (_event, _code, words, _url, main) => {
    if (main) {
      trouble = words || "it did not load";
    }
  });
  const refuse = (event: Event, _item: DownloadItem, from: WebContents) => {
    event.preventDefault();
    if (from === webContents) {
      trouble = "it is a file to download, not a page";
    }
  };
  quietly.on("will-download", refuse);
  const stop = () => window.destroy();
  signal.addEventListener("abort", stop, { once: true });
  const until = Date.now() + longestMs;
  try {
    void webContents.loadURL(address).catch(() => undefined);
    let seen: SeenPage | null = null;
    let stillSince = Date.now();
    while (!signal.aborted && Date.now() < until && trouble === null && status < 400) {
      await new Promise((resolve) => setTimeout(resolve, everyMs));
      if (status === 0 || window.isDestroyed()) {
        continue;
      }
      const now = await Promise.race([webContents.mainFrame.executeJavaScript(look).catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000))]) as (SeenPage & { readonly ready: boolean }) | null;
      if (now === null) {
        continue;
      }
      if (seen === null || now.text !== seen.text) {
        stillSince = Date.now();
      }
      seen = now;
      const size = now.text.trim().length;
      if (size > 0 && Date.now() - stillSince >= (now.ready && size >= fullPage ? settledMs : settledMs * 3)) {
        break;
      }
    }
    if (signal.aborted) {
      return unreadPage(asked, "you stopped me");
    }
    if (status >= 400) {
      return unreadPage(address, `the website answered with error ${status}`);
    }
    if (seen === null || seen.text.trim() === "") {
      return unreadPage(address, trouble ?? "it showed no text");
    }
    return pageRead(webContents.getURL(), seen, screenLimits.readText);
  } finally {
    signal.removeEventListener("abort", stop);
    quietly.off("will-download", refuse);
    if (!window.isDestroyed()) {
      window.destroy();
    }
  }
}
