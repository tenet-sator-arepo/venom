import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDigestMemory, openWatchMemory } from "../src/main/digest-memory.ts";

describe("remembering what each part of a file says", () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "venom-digests-"));
    file = join(dir, "nested", "digests.json");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it("keeps what VENOM watched across restarts, so a video is never paid for twice, and skips a broken entry", async () => {
    const watches = join(dir, "watched.json");
    const first = await openWatchMemory(watches);
    first.keep("link:https://youtu.be/XyZ123abc", { about: "A pivot table lesson.", length: "12:40", moments: [{ at: "1:05", seen: "Insert, PivotTable", said: "" }], words: [], heard: true });
    await first.save();
    await writeFile(watches, JSON.stringify({ ...JSON.parse(await readFile(watches, "utf8")), broken: { about: "" } }), "utf8");

    const again = await openWatchMemory(watches);
    expect(again.recall("link:https://youtu.be/XyZ123abc")?.length).toBe("12:40");
    expect(again.recall("broken")).toBeUndefined();
  });

  it("keeps summaries across restarts and forgets the oldest past the limit", async () => {
    const first = await openDigestMemory(file, 2);
    first.keep("a", { gist: "A", sections: [] });
    first.keep("b", { gist: "B", sections: [] });
    first.keep("c", { gist: "C", sections: ["Fees"] });
    await first.save();

    const again = await openDigestMemory(file, 2);
    expect(again.recall("a")).toBeUndefined();
    expect(again.recall("c")).toEqual({ gist: "C", sections: ["Fees"] });
  });

  it("starts empty from a broken file and skips broken entries", async () => {
    await (await openDigestMemory(file)).save();
    await writeFile(join(dir, "broken.json"), "not json", "utf8");
    expect((await openDigestMemory(join(dir, "broken.json"))).recall("a")).toBeUndefined();
    await writeFile(join(dir, "mixed.json"), JSON.stringify({ good: { gist: "G", sections: [] }, bad: { gist: "" } }), "utf8");
    const mixed = await openDigestMemory(join(dir, "mixed.json"));
    expect(mixed.recall("good")).toEqual({ gist: "G", sections: [] });
    expect(mixed.recall("bad")).toBeUndefined();
    await expect(readFile(file, "utf8")).rejects.toThrow();
  });
});
