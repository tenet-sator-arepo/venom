import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { jobSource, onWhite, scannedPages, scanPixels, wholeVideo, withScanMarks } from "../src/main/files.ts";

function pdf(objects: readonly Buffer[]): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let length = parts[0]?.length ?? 0;
  objects.forEach((body, index) => {
    offsets.push(length);
    const object = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), body, Buffer.from("\nendobj\n")]);
    parts.push(object);
    length += object.length;
  });
  const rows = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

function stream(head: string, data: Buffer): Buffer {
  return Buffer.concat([Buffer.from(`<< ${head} /Length ${data.length} >>\nstream\n`), data, Buffer.from("\nendstream")]);
}

const pixels = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
const words = "BT /F1 14 Tf 72 720 Td (The Ovenna wallet keeps fees at one percent.) Tj ET";
const scan = "q 595 0 0 842 0 0 cm /Im1 Do Q";

const mixed = pdf([
  Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
  Buffer.from("<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>"),
  Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>"),
  Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 7 0 R >> >> /Contents 8 0 R >>"),
  Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  stream("", Buffer.from(words)),
  stream("/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8", pixels),
  stream("", Buffer.from(scan)),
]);

let folder = "";

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "venom-scan-"));
  await writeFile(join(folder, "invoice.pdf"), mixed);
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

describe("scanned pages in a PDF", () => {
  it("finds a page with no text that a picture covers, and leaves a blank page alone", () => {
    expect(scannedPages(["Real words on this page.", "  ", " 12 ", ""], [0, 1, 0.9, 0])).toEqual([2, 3]);
  });

  it("marks where each scanned page sits in the text", () => {
    expect(withScanMarks(["Page one.", " ", "Page three."], [2])).toBe("Page one.\n[Page 2 has no text, it is a scan]\nPage three.");
  });

  it("reads the text pages and names the scanned ones of a real PDF", async () => {
    const source = await jobSource(join(folder, "invoice.pdf"), [folder]);
    expect(source).toMatchObject({ kind: "doc", parts: "2 pages, 1 scanned", scans: [2] });
    expect(source?.text).toBe("The Ovenna wallet keeps fees at one percent.\n[Page 2 has no text, it is a scan]");
  });

  it("takes the picture of a scanned page with its exact pixels", async () => {
    const [page] = await scanPixels(join(folder, "invoice.pdf"), [2]);
    expect(page).toMatchObject({ page: 2, width: 2, height: 2 });
    expect([...(page?.bgra ?? [])]).toEqual([0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255]);
  });

  it("puts see-through pixels on white paper, so black ink on a clear scan stays readable", () => {
    expect([...onWhite(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 255, 200, 100, 50, 128]))]).toEqual([255, 255, 255, 255, 0, 0, 0, 255, 152, 177, 227, 255]);
  });
});

describe("a whole short video for the watcher", () => {
  it("sends a short video whole with its type, and names it by its exact content", async () => {
    const clip = Buffer.from("fake mp4 bytes");
    await writeFile(join(folder, "clip.MOV"), clip);
    const whole = await wholeVideo(join(folder, "clip.MOV"));
    expect(whole).toEqual({ key: `file:${createHash("sha256").update(clip).digest("hex")}`, data: `data:video/quicktime;base64,${clip.toString("base64")}` });
  });

  it("leaves a video that is too big, empty or not a video to the moments", async () => {
    await writeFile(join(folder, "big.mp4"), Buffer.alloc(64));
    await writeFile(join(folder, "empty.mp4"), Buffer.alloc(0));
    expect(await wholeVideo(join(folder, "big.mp4"), 32)).toBeNull();
    expect(await wholeVideo(join(folder, "empty.mp4"))).toBeNull();
    expect(await wholeVideo(join(folder, "invoice.pdf"))).toBeNull();
  });
});
