import { extname } from "node:path";
import { FolderRefusal, type WorkshopFolder } from "./workshop-folder.ts";

export type Sight =
  | { readonly kind: "picture"; readonly path: string }
  | { readonly kind: "video"; readonly path: string }
  | { readonly kind: "page"; readonly address: string | null; readonly path: string | null }
  | { readonly kind: "screen" };

export interface Seen {
  readonly words: string;
  readonly pictures: readonly string[];
}

export type Look = (sight: Sight, signal: AbortSignal) => Promise<Seen>;

const pictures = new Set([".png", ".jpg", ".jpeg"]);
const videos = new Set([".mp4", ".m4v", ".mov", ".webm"]);
const pages = new Set([".html", ".htm", ".svg", ".gif", ".webp", ".bmp"]);
const ownServer = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:[/?#]|$)/iu;

export async function sightOf(at: string, folder: WorkshopFolder): Promise<Sight> {
  const wanted = at.trim();
  if (wanted.toLowerCase() === "screen") {
    return { kind: "screen" };
  }
  if (/^[a-z]+:\/\//iu.test(wanted)) {
    if (!ownServer.test(wanted)) {
      throw new FolderRefusal(`${wanted} is not this project's own server. Look only at a file in the project, an address on localhost, or screen.`);
    }
    return { kind: "page", address: wanted, path: null };
  }
  const path = await folder.place(wanted);
  const kind = extname(path).toLowerCase();
  if (pictures.has(kind)) {
    return { kind: "picture", path };
  }
  if (videos.has(kind)) {
    return { kind: "video", path };
  }
  if (pages.has(kind)) {
    return { kind: "page", address: null, path };
  }
  throw new FolderRefusal(`VENOM cannot look at ${wanted} as it is. Turn it into a png, or an mp4 when it moves or sounds, then look at that.`);
}

export function namedPictures(at: string, words: string, first: number, count: number): string {
  const which = count === 0 ? "No picture is attached." : count === 1 ? `Picture ${first} attached to your next step shows it.` : `Pictures ${first} to ${first + count - 1} attached to your next step show it, in order.`;
  return `Looked at ${at}. ${words} ${which}`.replace(/ {2,}/gu, " ").trim();
}
