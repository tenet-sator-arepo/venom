import { screenLimits } from "@venom/contracts";
import type { FileRead } from "./files.ts";

export interface SeenPage {
  readonly title: string;
  readonly text: string;
  readonly links: readonly { readonly words: string; readonly address: string }[];
}

const linksKept = 120;
const linkWords = 90;

const clip = (text: string, limit: number): string => (text.length <= limit ? text : `${text.slice(0, limit - 3)}...`);
const oneLine = (text: string): string => text.replace(/\s+/gu, " ").trim();

export function pageAddress(asked: string): string | null {
  const given = asked.trim();
  const address = /^https?:\/\//iu.test(given) ? given : /^www\./iu.test(given) ? `https://${given}` : "";
  return URL.canParse(address) ? new URL(address).href : null;
}

export function privateHost(address: string): boolean {
  if (!URL.canParse(address) || !/^https?:$/u.test(new URL(address).protocol)) {
    return false;
  }
  const host = new URL(address).hostname.replace(/^\[|\]$/gu, "").replace(/\.$/u, "").toLowerCase();
  return host === "localhost" || host.endsWith(".localhost") || /^(?:127|0)\./u.test(host) || /^169\.254\./u.test(host) || host === "::1" || host === "::" || host.startsWith("::ffff:") || host.startsWith("fe80:");
}

function behind(address: string): string {
  const url = new URL(address);
  const real = url.hostname.endsWith("duckduckgo.com") ? url.searchParams.get("uddg") : null;
  return real !== null && URL.canParse(real) ? real : address;
}

function linkLines(links: SeenPage["links"]): string[] {
  const kept = new Map<string, string>();
  for (const { words, address } of links) {
    const said = clip(oneLine(words), linkWords);
    if (said !== "" && /^https?:/iu.test(address) && URL.canParse(address)) {
      const goes = behind(address);
      kept.set(goes, kept.get(goes) ?? said);
    }
  }
  return [...kept].slice(0, linksKept).map(([address, words]) => `- ${words}: ${address}`);
}

export function pageRead(address: string, page: SeenPage, limit: number): FileRead {
  const lines = linkLines(page.links);
  const links = lines.length === 0 ? "" : `\n\nLinks on this page:\n${lines.join("\n")}`;
  const head = `${oneLine(page.title)}\n\n`;
  const body = page.text.replace(/[^\S\n]+/gu, " ").replace(/ ?\n ?/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
  const room = Math.max(0, limit - head.length - links.length);
  const cut = body.length > room;
  return {
    kind: "read",
    reading: { file: clip(address, screenLimits.fileName), text: `${head}${body.slice(0, room)}${links}`.slice(0, limit), cut },
    summary: clip(`Read the web page "${clip(oneLine(page.title) || address, 120)}" at ${address}${cut ? ", cut short because it is long" : ""}.`, screenLimits.detail),
  };
}

export function unreadPage(address: string, why: string): FileRead {
  return { kind: "unread", detail: clip(`I could not read ${address} directly: ${why}. Open it in the browser on the screen instead.`, screenLimits.detail) };
}
