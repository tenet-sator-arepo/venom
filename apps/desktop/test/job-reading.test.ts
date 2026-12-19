import type { ComprehendRequest, Comprehension, Digest } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import type { JobSource } from "../src/main/files.ts";
import type { Comprehended } from "../src/main/gateway-client.ts";
import { comprehendLooking, digestKey, gistText, readForJob, splitParts, type DigestMemory, type PartAsk } from "../src/main/job-reading.ts";

function memory(): DigestMemory & { readonly kept: Map<string, Digest> } {
  const kept = new Map<string, Digest>();
  return { kept, recall: (key) => kept.get(key), keep: (key, digest) => void kept.set(key, digest) };
}

const doc = (name: string, text: string): JobSource => ({ path: `/home/me/Documents/${name}`, name, kind: "doc", parts: "a document", text });

const understood: Comprehension = { goal: "One page on the wallet.", steps: ["Read it all."], deliverable: "A one page summary", sure: 80, files: [], open: [], reply: null, look: [] };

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
    const tools = { shrink: async () => null, readPart, memory: kept };
    const long = doc("book.pdf", "Fees are 1 percent.\n".repeat(2000));

    const first = await readForJob([doc("note.txt", "Short note."), long], tools);
    expect(first.files[0]).toEqual({ name: "note.txt", kind: "doc", parts: "a document", text: "Short note.", picture: null });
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
    const tools = { shrink: async (path: string) => (path.endsWith("logo.png") ? "cGljdHVyZQ==" : null), readPart: async () => null, memory: memory() };
    const picture: JobSource = { path: "/home/me/Desktop/logo.png", name: "logo.png", kind: "image", parts: "an image", text: "" };
    const broken: JobSource = { ...picture, path: "/home/me/Desktop/odd.png", name: "odd.png" };
    const read = await readForJob([doc("book.pdf", "word ".repeat(5000)), picture, broken], tools);

    expect(read.files[0]?.parts).toBe("a document, only the start read");
    expect(read.files[0]?.text).toHaveLength(15_000);
    expect(read.files[1]).toEqual({ name: "logo.png", kind: "image", parts: "an image", text: "", picture: "cGljdHVyZQ==" });
    expect(read.files[2]).toMatchObject({ parts: "an image VENOM could not open", picture: null });
    expect(read.parts.size).toBe(0);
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
