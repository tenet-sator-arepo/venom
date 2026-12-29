import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { browserHomes, savedPlaces } from "../src/main/places.ts";

const made: string[] = [];

async function browser(profiles: Record<string, { readonly name: string; readonly mail?: string; readonly shortcuts?: readonly [string, string][]; readonly bookmarks?: readonly [string, string][] }>): Promise<string> {
  const data = await mkdtemp(join(tmpdir(), "venom-places-"));
  made.push(data);
  const cache = Object.fromEntries(Object.entries(profiles).map(([folder, profile]) => [folder, { name: profile.name, user_name: profile.mail ?? "" }]));
  await writeFile(join(data, "Local State"), JSON.stringify({ profile: { info_cache: cache } }));
  for (const [folder, profile] of Object.entries(profiles)) {
    await mkdir(join(data, folder));
    await writeFile(join(data, folder, "Preferences"), JSON.stringify({ custom_links: { initialized: true, list: (profile.shortcuts ?? []).map(([title, url]) => ({ title, url, isMostVisited: false })) } }));
    const children = (profile.bookmarks ?? []).map(([name, url]) => ({ type: "url", name, url }));
    await writeFile(join(data, folder, "Bookmarks"), JSON.stringify({ roots: { bookmark_bar: { type: "folder", children: [{ type: "folder", name: "Work", children }] }, other: { type: "folder", children: [] } } }));
  }
  return data;
}

afterEach(async () => {
  await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })));
});

describe("her saved places", () => {
  it("reads New Tab shortcuts first, then bookmarks in folders, for every profile with its account", async () => {
    const chrome = await browser({
      Default: { name: "Your Chrome", mail: "cedrickngabo03@gmail.com", shortcuts: [["ASW", "https://console.aws.amazon.com/"], ["ALX", "https://www.alxafrica.com/"]], bookmarks: [["Docker implementation", "https://github.com/docker"], ["Notes", "file:///C:/notes.txt"]] },
      "Profile 1": { name: "Slasher", bookmarks: [["GitHub", "https://github.com/"], ["Same again", "https://github.com/"]] },
      "Profile 2": { name: "Novemba", mail: "novemba42@gmail.com" },
    });
    expect(await savedPlaces([{ browser: "Chrome", data: chrome }])).toEqual([
      { browser: "Chrome", profile: "Your Chrome", account: "cedrickngabo03@gmail.com", kind: "profile", title: "", url: "https://www.google.com/" },
      { browser: "Chrome", profile: "Slasher", account: null, kind: "profile", title: "", url: "https://www.google.com/" },
      { browser: "Chrome", profile: "Novemba", account: "novemba42@gmail.com", kind: "profile", title: "", url: "https://www.google.com/" },
      { browser: "Chrome", profile: "Your Chrome", account: "cedrickngabo03@gmail.com", kind: "shortcut", title: "ASW", url: "https://console.aws.amazon.com/" },
      { browser: "Chrome", profile: "Your Chrome", account: "cedrickngabo03@gmail.com", kind: "shortcut", title: "ALX", url: "https://www.alxafrica.com/" },
      { browser: "Chrome", profile: "Your Chrome", account: "cedrickngabo03@gmail.com", kind: "bookmark", title: "Docker implementation", url: "https://github.com/docker" },
      { browser: "Chrome", profile: "Slasher", account: null, kind: "bookmark", title: "GitHub", url: "https://github.com/" },
    ]);
  });

  it("gives nothing for a browser that is not installed or files that cannot be read, and keeps the list short", async () => {
    const broken = await mkdtemp(join(tmpdir(), "venom-places-"));
    made.push(broken);
    await writeFile(join(broken, "Local State"), "{ not json");
    const many = await browser({ Default: { name: "Work", bookmarks: Array.from({ length: 50 }, (_, index) => [`Site ${index}`, `https://site${index}.example/`] as [string, string]) } });
    expect(await savedPlaces([{ browser: "Edge", data: join(broken, "missing") }, { browser: "Brave", data: broken }])).toEqual([]);
    expect(await savedPlaces([{ browser: "Chrome", data: many }])).toHaveLength(31);
    expect(browserHomes(undefined)).toEqual([]);
    expect(browserHomes("C:\\Users\\me\\AppData\\Local").map((home) => home.browser)).toEqual(["Chrome", "Edge", "Brave"]);
  });
});
