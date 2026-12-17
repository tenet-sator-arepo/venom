import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileKind, foundInFolder } from "../src/main/files.ts";

const made: string[] = [];

afterEach(async () => {
  await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function home(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "venom-find-"));
  made.push(dir);
  return dir;
}

function places(home: string): readonly string[] {
  return [join(home, "Downloads"), join(home, "Documents"), join(home, "Desktop")];
}

describe("naming a file's kind by its ending", () => {
  it("sorts images, videos and documents, and leaves the rest as other", () => {
    expect(fileKind("logo.PNG")).toBe("image");
    expect(fileKind("walkthrough.mp4")).toBe("video");
    expect(fileKind("Q4.pdf")).toBe("doc");
    expect(fileKind("report.xlsx")).toBe("doc");
    expect(fileKind("archive.zip")).toBe("other");
    expect(fileKind("noext")).toBe("other");
  });
});

describe("finding files in a folder", () => {
  it("lists the real files by name, skipping folders, hidden and half-downloaded ones", async () => {
    const h = await home();
    const folder = join(h, "Downloads", "Statements");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "b-invoice.pdf"), "x".repeat(2048));
    await writeFile(join(folder, "a-photo.png"), "y".repeat(500));
    await writeFile(join(folder, ".hidden"), "z");
    await writeFile(join(folder, "part.crdownload"), "z");
    await mkdir(join(folder, "sub"));
    const result = await foundInFolder("Downloads/Statements", places(h), h);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.files.map((file) => file.name)).toEqual(["a-photo.png", "b-invoice.pdf"]);
      expect(result.files.map((file) => file.kind)).toEqual(["image", "doc"]);
      expect(result.files.at(1)?.bytes).toBe(2048);
    }
  });

  it("refuses a folder outside Downloads, Documents and Desktop, and explains a missing or blank one", async () => {
    const h = await home();
    await mkdir(join(h, "Downloads"), { recursive: true });
    expect(await foundInFolder("/etc", places(h), h)).toEqual({ ok: false, reason: expect.stringContaining("outside") });
    expect((await foundInFolder("Downloads/nope", places(h), h)).ok).toBe(false);
    expect(await foundInFolder("   ", places(h), h)).toEqual({ ok: false, reason: expect.stringContaining("which folder") });
  });
});
