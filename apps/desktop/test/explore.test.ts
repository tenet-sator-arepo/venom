import type { Digest, Watched, WebFound } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import type { FindResult } from "../src/shared/bridge.ts";
import type { FileRead, JobSource } from "../src/main/files.ts";
import { explore, exploreEntry, exploredFiles, shareRoom, type ExploredFile, type ExploreTools } from "../src/main/explore.ts";
import type { Kept } from "../src/main/job-reading.ts";

function kept<T>(): Kept<T> & { readonly saved: Map<string, T> } {
  const saved = new Map<string, T>();
  return { saved, recall: (key) => saved.get(key), keep: (key, value) => void saved.set(key, value) };
}

const beat: Watched = { about: "How to make a beat in BandLab. It shows loops and effects.", length: "8:48", moments: [{ at: "0:42", seen: "The plus button", said: "" }, { at: "1:30", seen: "BandLab Sounds", said: "Pick a chill feel" }], words: [], heard: true };

const page: FileRead = { kind: "read", reading: { file: "https://www.bandlab.com/learn", text: "BandLab basics\n\nOpen the mixer, then add a track.", cut: false }, summary: "Read it." };

const samples: FindResult = { ok: true, folder: "C:\\Users\\me\\Downloads\\lofi-pack", files: Array.from({ length: 11 }, (_, index) => ({ name: `kick-${index}.wav`, path: `C:\\Users\\me\\Downloads\\lofi-pack\\kick-${index}.wav`, kind: "other" as const, bytes: 2048 })) };

function tools(overrides: Partial<ExploreTools> = {}): ExploreTools & { readonly watching: string[]; readonly searching: string[]; readonly learning: string[] } {
  const watching: string[] = [];
  const searching: string[] = [];
  const learning: string[] = [];
  return {
    watching,
    searching,
    learning,
    shrink: async () => null,
    scans: async () => [],
    frames: async () => null,
    videoData: async () => null,
    watch: async (_name, video) => {
      watching.push(video);
      return beat;
    },
    watched: kept<Watched>(),
    learn: (_taught, source) => void learning.push(source.ref),
    readPart: async (): Promise<Digest | null> => null,
    memory: kept<Digest>(),
    readPage: async () => page,
    isFile: async () => false,
    fileSource: async (): Promise<JobSource | null> => null,
    folder: async (asked) => ({ ok: false, reason: `VENOM could not find "${asked}".` }),
    search: async (query): Promise<readonly WebFound[] | null> => {
      searching.push(query);
      return [{ title: "BandLab basics", url: "https://www.bandlab.com/learn", why: "Shows the mixer." }];
    },
    kept: kept<ExploredFile>(),
    ...overrides,
  };
}

describe("telling what she gave VENOM to explore", () => {
  it("tells a video, a web page, a path and plain words apart, even with words around a link", () => {
    expect(exploreEntry("learn from video on youtube : https://youtu.be/tdXKLxua0f4?si=kC2")).toEqual({ kind: "video", value: "https://youtu.be/tdXKLxua0f4?si=kC2" });
    expect(exploreEntry("https://www.bandlab.com/learn")).toEqual({ kind: "page", value: "https://www.bandlab.com/learn" });
    expect(exploreEntry("read this guide https://docs.example.com/start.")).toEqual({ kind: "page", value: "https://docs.example.com/start" });
    expect(exploreEntry('"C:\\Users\\me\\Downloads\\lofi-pack"')).toEqual({ kind: "path", value: "C:\\Users\\me\\Downloads\\lofi-pack" });
    expect(exploreEntry("/home/me/Documents/notes.md")).toEqual({ kind: "path", value: "/home/me/Documents/notes.md" });
    expect(exploreEntry("lo-fi beat tempo and chords")).toEqual({ kind: "words", value: "lo-fi beat tempo and chords" });
    expect(exploreEntry("   ")).toBeNull();
  });
});

describe("exploring each thing she gave", () => {
  it("watches a video once, learns from it once, and keeps it ready for understanding", async () => {
    const using = tools();
    const first = await explore("https://youtu.be/tdXKLxua0f4", false, using);
    const again = await explore("https://youtu.be/tdXKLxua0f4", false, using);

    expect(first).toMatchObject({ ok: true, source: { kind: "video", key: "link:https://youtu.be/tdXKLxua0f4", name: "https://youtu.be/tdXKLxua0f4", title: "How to make a beat in BandLab.", length: "8:48", heard: "Pick a chill feel" } });
    expect(again.ok && again.source.moments).toHaveLength(2);
    expect(using.watching).toEqual(["https://youtu.be/tdXKLxua0f4"]);
    expect(using.learning).toEqual(["https://youtu.be/tdXKLxua0f4"]);
    expect(using.kept.recall("link:https://youtu.be/tdXKLxua0f4")?.file.text).toContain("1:30 | seen: BandLab Sounds");
  });

  it("says plainly when a video could not be watched", async () => {
    expect(await explore("https://youtu.be/private123", false, tools({ watch: async () => null }))).toEqual({ ok: false, reason: "VENOM could not watch this video. Check that it is public and try again." });
  });

  it("reads a web page and names it by its title", async () => {
    const using = tools();
    const read = await explore("https://www.bandlab.com/learn", false, using);
    expect(read).toMatchObject({ ok: true, source: { kind: "page", name: "BandLab basics", detail: "bandlab.com · a web page" } });
    expect(using.kept.recall("page:https://www.bandlab.com/learn")?.file).toMatchObject({ name: "BandLab basics", kind: "doc", text: page.kind === "read" ? page.reading.text : "" });
    expect(await explore("https://gone.example.com", false, tools({ readPage: async () => ({ kind: "unread", detail: "It did not load." }) }))).toEqual({ ok: false, reason: "It did not load." });
  });

  it("finds the folder her words mean and hands over only the files VENOM can read for the job", async () => {
    const found = await explore("my lofi samples", false, tools({ folder: async () => samples }));
    expect(found).toMatchObject({ ok: true, source: { kind: "folder", name: "lofi-pack", detail: "11 files, VENOM reads the first 8" } });
    expect(found.ok && found.source.paths).toHaveLength(8);
  });

  it("searches the web only when she turned it on, and says how to turn it on", async () => {
    const off = tools();
    expect(await explore("lo-fi beat tempo and chords", false, off)).toEqual({ ok: false, reason: 'VENOM could not find "lo-fi beat tempo and chords". Turn on web search to look it up online.' });
    expect(off.searching).toEqual([]);

    const on = tools();
    const searched = await explore("lo-fi beat tempo and chords", true, on);
    expect(on.searching).toEqual(["lo-fi beat tempo and chords"]);
    expect(searched).toMatchObject({ ok: true, source: { kind: "search", detail: "1 page found", found: [{ url: "https://www.bandlab.com/learn" }] } });
  });

  it("never searches the web for a path, and reads a single file only in her own places", async () => {
    const using = tools({ isFile: async () => true });
    expect(await explore("C:\\Windows\\win.ini", true, using)).toEqual({ ok: false, reason: "VENOM only reads files in your Downloads, Documents and Desktop." });
    expect(using.searching).toEqual([]);
  });
});

describe("handing explored things to understanding", () => {
  it("takes each kept thing once, in her order, within the room left", () => {
    const store = kept<ExploredFile>();
    store.keep("page:a", { file: { name: "A", kind: "doc", parts: "a web page", text: "a", pictures: [] }, parts: ["one", "two"] });
    store.keep("link:b", { file: { name: "B", kind: "video", parts: "a YouTube video", text: "b", pictures: [] }, parts: [] });
    const taken = exploredFiles(["page:a", "page:a", "gone", "link:b"], store, 1);
    expect(taken.files.map((file) => file.name)).toEqual(["A"]);
    expect([...taken.parts.keys()]).toEqual(["A"]);
    expect(exploredFiles(["page:a", "link:b"], store, 8).files.map((file) => file.name)).toEqual(["A", "B"]);
  });

  it("keeps a place for what she explored, even beside a full folder", () => {
    expect(shareRoom(8, 1)).toEqual({ files: 7, explored: 1 });
    expect(shareRoom(8, 6)).toEqual({ files: 4, explored: 4 });
    expect(shareRoom(2, 1)).toEqual({ files: 2, explored: 1 });
    expect(shareRoom(8, 0)).toEqual({ files: 8, explored: 0 });
  });
});
