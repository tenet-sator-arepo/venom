import type { ComprehendRequest, Comprehension, Digest, SkillSource, Watched } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import type { JobSource } from "../src/main/files.ts";
import type { Comprehended } from "../src/main/gateway-client.ts";
import { allot, comprehendLooking, digestKey, frameTimes, gistText, linkSource, momentWords, readForJob, splitParts, watchedText, youtubeLinks, type DigestMemory, type Kept, type PartAsk, type ReadingTools } from "../src/main/job-reading.ts";

function memory(): DigestMemory & { readonly kept: Map<string, Digest> } {
  const kept = new Map<string, Digest>();
  return { kept, recall: (key) => kept.get(key), keep: (key, digest) => void kept.set(key, digest) };
}

const doc = (name: string, text: string): JobSource => ({ path: `/home/me/Documents/${name}`, name, kind: "doc", parts: "a document", text, scans: [] });

function kept<T>(): Kept<T> & { readonly saved: Map<string, T> } {
  const saved = new Map<string, T>();
  return { saved, recall: (key) => saved.get(key), keep: (key, value) => void saved.set(key, value) };
}

const blind = { shrink: async () => null, scans: async () => [], frames: async () => null, videoData: async () => null, watch: async () => null, watched: kept<Watched>(), learn: () => undefined } satisfies Partial<ReadingTools>;

const understood: Comprehension = { goal: "One page on the wallet.", steps: ["Read it all."], deliverable: "A one page summary", sure: 80, files: [], open: [], reply: null, look: [], sources: [], missing: [], sureness: null };

describe("splitting a long file into parts", () => {
  it("keeps every character, breaks at line ends, and cuts a line only when it alone is too long", () => {
    const text = `${"a".repeat(6)}\n${"b".repeat(6)}\n${"c".repeat(25)}\n\n   \nend`;
    const parts = splitParts(text, 10);
    expect(parts.join("")).toBe(text);
    expect(parts.every((part) => part.length <= 10)).toBe(true);
    expect(parts[0]).toBe(`${"a".repeat(6)}\n`);
  });
});

describe("summaries that fit in one message", () => {
  it("numbers each part and shares the room fairly between them", () => {
    const digests = Array.from({ length: 40 }, (): Digest => ({ gist: "x".repeat(1500), sections: ["Fees"] }));
    const text = gistText(digests);
    expect(text.length).toBeLessThanOrEqual(15_000);
    expect(text.startsWith("Part 1 of 40: ")).toBe(true);
    expect(text).toContain("Part 40 of 40: ");
    expect(gistText([{ gist: "Fees are low.", sections: ["Fees", "Limits"] }])).toBe("Part 1 of 1: Fees are low. Sections: Fees, Limits.");
  });
});

describe("reading a job's files", () => {
  it("keeps a short file whole, reads a long one part by part once, and remembers the parts", async () => {
    const asked: PartAsk[] = [];
    const readPart = async (ask: PartAsk): Promise<Digest> => {
      asked.push(ask);
      return { gist: `Gist of part ${ask.part}`, sections: [] };
    };
    const kept = memory();
    const tools = { ...blind, readPart, memory: kept };
    const long = doc("book.pdf", "Fees are 1 percent.\n".repeat(2000));

    const first = await readForJob([doc("note.txt", "Short note."), long], tools);
    expect(first.files[0]).toEqual({ name: "note.txt", kind: "doc", parts: "a document", text: "Short note.", pictures: [] });
    expect(first.files[1]?.parts).toBe("a document, 3 parts, read in full");
    expect(first.files[1]?.text).toBe("Part 1 of 3: Gist of part 1\nPart 2 of 3: Gist of part 2\nPart 3 of 3: Gist of part 3");
    expect(asked.map((ask) => [ask.part, ask.of])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(first.parts.get("book.pdf")?.join("")).toBe(long.text);
    expect(kept.kept.has(digestKey(first.parts.get("book.pdf")?.[0] ?? ""))).toBe(true);

    await readForJob([long], tools);
    expect(asked).toHaveLength(3);
  });

  it("falls back to the start of a long file when a part cannot be read, and shows pictures it can open", async () => {
    const tools = { ...blind, shrink: async (path: string) => (path.endsWith("logo.png") ? "cGljdHVyZQ==" : null), readPart: async () => null, memory: memory() };
    const picture: JobSource = { path: "/home/me/Desktop/logo.png", name: "logo.png", kind: "image", parts: "an image", text: "", scans: [] };
    const broken: JobSource = { ...picture, path: "/home/me/Desktop/odd.png", name: "odd.png" };
    const read = await readForJob([doc("book.pdf", "word ".repeat(5000)), picture, broken], tools);

    expect(read.files[0]?.parts).toBe("a document, only the start read");
    expect(read.files[0]?.text).toHaveLength(15_000);
    expect(read.files[1]).toEqual({ name: "logo.png", kind: "image", parts: "an image", text: "", pictures: ["cGljdHVyZQ=="] });
    expect(read.files[2]).toMatchObject({ parts: "an image VENOM could not open", pictures: [] });
    expect(read.parts.size).toBe(0);
  });
});

describe("seeing videos and scanned pages", () => {
  it("shares the eight pictures fairly, so every picture file gets at least one", () => {
    expect(allot([1, 8, 3, 1])).toEqual([1, 3, 3, 1]);
    expect(allot([8])).toEqual([8]);
    expect(allot([0, 1, 0])).toEqual([0, 1, 0]);
    expect(allot([8, 8, 8, 8, 8, 8, 8, 8, 1])).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0]);
  });

  it("spreads the moments of a video from its start to its end and tells them as clock times", () => {
    expect(frameTimes(40, 8)).toEqual([2.5, 7.5, 12.5, 17.5, 22.5, 27.5, 32.5, 37.5]);
    expect(frameTimes(Number.NaN, 8)).toEqual([0]);
    expect(frameTimes(-1, 3)).toEqual([0]);
    expect([momentWords(8), momentWords(130), momentWords(3725)]).toEqual(["0:08", "2:10", "1:02:05"]);
  });

  it("looks at the moments of a video and the scanned pages of a document within the room it has", async () => {
    const counts: number[] = [];
    const pages: (readonly number[])[] = [];
    const tools: ReadingTools = {
      ...blind,
      shrink: async () => "bG9nbw==",
      scans: async (_path, asked) => {
        pages.push(asked);
        return asked.map((page) => ({ page, picture: `cGFnZQ${page}` }));
      },
      frames: async (_path, count) => {
        counts.push(count);
        return { seconds: 130, moments: frameTimes(130, count).map((at) => ({ at, picture: "ZnJhbWU=" })) };
      },
      readPart: async () => null,
      memory: memory(),
    };
    const video: JobSource = { path: "/home/me/Desktop/demo.mp4", name: "demo.mp4", kind: "video", parts: "a video", text: "", scans: [] };
    const scanned: JobSource = { ...doc("invoice.pdf", "Page one.\n[Page 2 has no text, it is a scan]"), parts: "9 pages, 8 scanned", scans: [2, 3, 4, 5, 6, 7, 8, 9] };
    const logo: JobSource = { path: "/home/me/Desktop/logo.png", name: "logo.png", kind: "image", parts: "an image", text: "", scans: [] };
    const read = await readForJob([video, scanned, logo], tools);

    expect(counts).toEqual([4]);
    expect(pages).toEqual([[2, 3, 4]]);
    expect(read.files[0]).toMatchObject({ kind: "video", parts: "a video, 2:10 long, moments at 0:16, 0:49, 1:21, 1:54", text: "" });
    expect(read.files[0]?.pictures).toHaveLength(4);
    expect(read.files[1]).toMatchObject({ parts: "9 pages, 8 scanned, scanned pages seen: 2, 3, 4", pictures: ["cGFnZQ2", "cGFnZQ3", "cGFnZQ4"] });
    expect(read.files[2]?.pictures).toEqual(["bG9nbw=="]);
    expect(read.files.reduce((count, file) => count + file.pictures.length, 0)).toBe(8);
  });

  it("says so plainly when a video or a scan cannot be opened", async () => {
    const tools: ReadingTools = { ...blind, scans: async () => { throw new Error("broken"); }, readPart: async () => null, memory: memory() };
    const video: JobSource = { path: "/home/me/Desktop/odd.mkv", name: "odd.mkv", kind: "video", parts: "a video", text: "", scans: [] };
    const scanned: JobSource = { ...doc("scan.pdf", "[Page 1 has no text, it is a scan]"), parts: "1 page, 1 scanned", scans: [1] };
    const read = await readForJob([video, scanned], tools);

    expect(read.files[0]).toEqual({ name: "odd.mkv", kind: "video", parts: "a video VENOM could not open", text: "", pictures: [] });
    expect(read.files[1]).toMatchObject({ parts: "1 page, 1 scanned, scanned pages not seen", pictures: [] });
  });
});

describe("watching a whole video", () => {
  const pivot: Watched = { about: "How to make a pivot table in Excel.", length: "12:40", moments: [{ at: "1:05", seen: "Insert, PivotTable", said: "First pick your data" }, { at: "3:10", seen: "Rows: Region", said: "" }], words: ["=SUM(B2:B9)"], heard: true };

  it("finds YouTube links in her words, written any usual way, once each, and nothing else", () => {
    const words = "Learn from youtube.com/watch?v=pivot42aa and https://youtu.be/XyZ123abc. Also http://www.youtube.com/shorts/Short01x, again https://youtu.be/XyZ123abc and https://example.com/watch?v=pivot42aa";
    expect(youtubeLinks(words)).toEqual(["https://youtube.com/watch?v=pivot42aa", "https://youtu.be/XyZ123abc", "https://www.youtube.com/shorts/Short01x"]);
    expect(youtubeLinks("no video here")).toEqual([]);
  });

  it("writes what VENOM saw and heard, with the time of each moment", () => {
    expect(watchedText(pivot)).toBe(
      'About: How to make a pivot table in Excel.\nVENOM watched the whole video and heard its sound.\nMoments:\n1:05 | seen: Insert, PivotTable | said: "First pick your data"\n3:10 | seen: Rows: Region\nWords on the screen: =SUM(B2:B9)',
    );
  });

  it("watches a YouTube link once, remembers it, learns from it once, and leaves the pictures to the other files", async () => {
    const watching: string[] = [];
    const learning: [string, SkillSource][] = [];
    const watched = kept<Watched>();
    const tools: ReadingTools = {
      ...blind,
      learn: (taught, source) => void learning.push([taught, source]),
      shrink: async () => "bG9nbw==",
      watch: async (_name, video) => {
        watching.push(video);
        return pivot;
      },
      watched,
      readPart: async () => null,
      memory: memory(),
    };
    const link = linkSource("https://youtu.be/XyZ123abc");
    const logo: JobSource = { path: "/home/me/Desktop/logo.png", name: "logo.png", kind: "image", parts: "an image", text: "", scans: [] };
    const first = await readForJob([link, logo], tools);
    const again = await readForJob([link], tools);

    expect(watching).toEqual(["https://youtu.be/XyZ123abc"]);
    expect(first.files[0]).toMatchObject({ name: "https://youtu.be/XyZ123abc", kind: "video", parts: "a YouTube video, 12:40, watched whole with its sound", pictures: [] });
    expect(first.files[0]?.text).toContain('1:05 | seen: Insert, PivotTable | said: "First pick your data"');
    expect(first.files[1]?.pictures).toEqual(["bG9nbw=="]);
    expect(again.files[0]).toEqual(first.files[0]);
    expect([...watched.saved.keys()]).toEqual(["link:https://youtu.be/XyZ123abc"]);
    expect(learning).toEqual([[watchedText(pivot), { kind: "video", ref: "https://youtu.be/XyZ123abc", title: "How to make a pivot table in Excel." }]]);
  });

  it("watches a short video from her computer whole, and takes its moments when it is too big or cannot be watched", async () => {
    const counts: number[] = [];
    const frames = async (_path: string, count: number) => {
      counts.push(count);
      return { seconds: 40, moments: frameTimes(40, count).map((at) => ({ at, picture: "ZnJhbWU=" })) };
    };
    const short: JobSource = { path: "/home/me/Desktop/short.mp4", name: "short.mp4", kind: "video", parts: "a video", text: "", scans: [] };
    const long: JobSource = { ...short, path: "/home/me/Desktop/long.mp4", name: "long.mp4" };
    const tools: ReadingTools = {
      ...blind,
      frames,
      videoData: async (path) => (path.endsWith("short.mp4") ? { key: "file:abc", data: "data:video/mp4;base64,AAAA" } : null),
      watch: async () => pivot,
      watched: kept<Watched>(),
      readPart: async () => null,
      memory: memory(),
    };
    const read = await readForJob([short, long], tools);
    const failing = await readForJob([short], { ...tools, watch: async () => null, watched: kept<Watched>() });

    expect(read.files[0]).toMatchObject({ parts: "a video, 12:40, watched whole with its sound", pictures: [] });
    expect(read.files[1]?.parts).toMatch(/^a video, 0:40 long, moments at /);
    expect(failing.files[0]?.pictures).toHaveLength(8);
    expect(counts).toEqual([4, 8]);
  });

  it("says plainly when a YouTube link cannot be watched", async () => {
    const read = await readForJob([linkSource("https://youtu.be/XyZ123abc")], { ...blind, readPart: async () => null, memory: memory() });
    expect(read.files[0]).toEqual({ name: "https://youtu.be/XyZ123abc", kind: "video", parts: "a YouTube video VENOM could not watch", text: "", pictures: [] });
  });
});

describe("opening the exact words of a part when VENOM asks", () => {
  const question = { job: "Sum up the book", files: [], notes: [], talk: [{ speaker: "user" as const, text: "What are the fees?" }] };
  const parts = new Map([["book.pdf", ["Part one words.", "Fees are 1 percent."]]]);

  it("asks again once with the parts it named, and only real parts", async () => {
    const calls: Omit<ComprehendRequest, "request_id">[] = [];
    const comprehend = async (asked: Omit<ComprehendRequest, "request_id">): Promise<Comprehended> => {
      calls.push(asked);
      return calls.length === 1 ? { ok: true, understanding: { ...understood, look: [{ name: "book.pdf", part: 2 }, { name: "book.pdf", part: 9 }] } } : { ok: true, understanding: { ...understood, reply: "Fees are 1 percent.", look: [{ name: "book.pdf", part: 2 }] } };
    };
    const result = await comprehendLooking(question, parts, comprehend);

    expect(calls.map((call) => call.opened)).toEqual([[], [{ name: "book.pdf", part: 2, text: "Fees are 1 percent." }]]);
    expect(result).toMatchObject({ ok: true, understanding: { reply: "Fees are 1 percent." } });
  });

  it("answers straight away when nothing needs opening, and keeps the first answer if the second fails", async () => {
    let calls = 0;
    const plain = await comprehendLooking(question, parts, async () => {
      calls += 1;
      return { ok: true, understanding: understood };
    });
    expect(calls).toBe(1);
    expect(plain).toMatchObject({ ok: true });

    let turn = 0;
    const kept = await comprehendLooking(question, parts, async (): Promise<Comprehended> => {
      turn += 1;
      return turn === 1 ? { ok: true, understanding: { ...understood, look: [{ name: "book.pdf", part: 1 }] } } : { ok: false, code: "internal", reason: "Busy." };
    });
    expect(kept).toMatchObject({ ok: true, understanding: { look: [{ name: "book.pdf", part: 1 }] } });
  });
});
