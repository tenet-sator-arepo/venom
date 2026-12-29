import { screenLimits, type SavedPlace } from "@venom/contracts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export interface BrowserHome {
  readonly browser: string;
  readonly data: string;
}

interface Profile {
  readonly folder: string;
  readonly name: string;
  readonly account: string | null;
}

const perProfile = 30;
const profileUrl = "https://www.google.com/";

export function browserHomes(local: string | undefined): readonly BrowserHome[] {
  if (local === undefined || local === "") {
    return [];
  }
  return [
    { browser: "Chrome", data: join(local, "Google", "Chrome", "User Data") },
    { browser: "Edge", data: join(local, "Microsoft", "Edge", "User Data") },
    { browser: "Brave", data: join(local, "BraveSoftware", "Brave-Browser", "User Data") },
  ];
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value ? (value as Record<string, unknown>)[key] : undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clipped(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 3)}...` : value;
}

function web(url: string): boolean {
  return /^https?:\/\//.test(url) && url.length <= screenLimits.placeUrl;
}

function profilesOf(state: unknown): readonly Profile[] {
  const cache = field(field(state, "profile"), "info_cache");
  if (typeof cache !== "object" || cache === null) {
    return [];
  }
  return Object.entries(cache).map(([folder, about]) => {
    const name = text(field(about, "name")) || folder;
    const account = text(field(about, "user_name"));
    return { folder, name: clipped(name, screenLimits.placeProfile), account: account === "" ? null : clipped(account, screenLimits.placeProfile) };
  });
}

function shortcutsOf(preferences: unknown): readonly { readonly title: string; readonly url: string }[] {
  const list = field(field(preferences, "custom_links"), "list");
  if (!Array.isArray(list)) {
    return [];
  }
  return list.map((link) => ({ title: text(field(link, "title")), url: text(field(link, "url")) }));
}

function bookmarksOf(bookmarks: unknown): readonly { readonly title: string; readonly url: string }[] {
  const found: { title: string; url: string }[] = [];
  const walk = (node: unknown) => {
    if (field(node, "type") === "url") {
      found.push({ title: text(field(node, "name")), url: text(field(node, "url")) });
      return;
    }
    const children = field(node, "children");
    if (Array.isArray(children)) {
      for (const child of children) {
        walk(child);
      }
    }
  };
  const roots = field(bookmarks, "roots");
  for (const root of ["bookmark_bar", "other", "synced"]) {
    walk(field(roots, root));
  }
  return found;
}

async function placesOf(home: BrowserHome, profile: Profile): Promise<SavedPlace[]> {
  const folder = join(home.data, profile.folder);
  const [preferences, bookmarks] = await Promise.all([readJson(join(folder, "Preferences")), readJson(join(folder, "Bookmarks"))]);
  const seen = new Set<string>();
  const places: SavedPlace[] = [];
  const add = (kind: SavedPlace["kind"], links: readonly { readonly title: string; readonly url: string }[]) => {
    for (const link of links) {
      if (places.length >= perProfile || !web(link.url) || seen.has(link.url)) {
        continue;
      }
      seen.add(link.url);
      places.push({ browser: home.browser, profile: profile.name, account: profile.account, kind, title: clipped(link.title, screenLimits.placeTitle), url: link.url });
    }
  };
  add("shortcut", shortcutsOf(preferences));
  add("bookmark", bookmarksOf(bookmarks));
  return places;
}

export async function savedPlaces(homes: readonly BrowserHome[]): Promise<SavedPlace[]> {
  const found: SavedPlace[] = [];
  const people: SavedPlace[] = [];
  for (const home of homes) {
    const profiles = profilesOf(await readJson(join(home.data, "Local State")));
    people.push(...profiles.map(({ name, account }): SavedPlace => ({ browser: home.browser, profile: name, account, kind: "profile", title: "", url: profileUrl })));
    for (const each of await Promise.all(profiles.map((profile) => placesOf(home, profile)))) {
      found.push(...each);
    }
  }
  const shortcuts = found.filter((place) => place.kind === "shortcut");
  const bookmarks = found.filter((place) => place.kind === "bookmark");
  return [...people, ...shortcuts, ...bookmarks].slice(0, screenLimits.places);
}
