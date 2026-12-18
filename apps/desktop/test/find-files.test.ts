import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileKind, folderChoices, foundInFolder, knownPlaces, readFolderAt, understand } from "../src/main/files.ts";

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
    expect((await foundInFolder("/etc", places(h), h)).ok).toBe(false);
    expect((await foundInFolder("Downloads/nope", places(h), h)).ok).toBe(false);
    expect(await foundInFolder("   ", places(h), h)).toEqual({ ok: false, reason: expect.stringContaining("which folder") });
  });

  it("finds a folder by name even when the user types a phrase like 'Ovena in downloads'", async () => {
    const h = await home();
    const ovena = join(h, "Downloads", "Ovena");
    await mkdir(ovena, { recursive: true });
    await writeFile(join(ovena, "report.pdf"), "x".repeat(10));
    const result = await foundInFolder("Ovena in downloads", places(h), h);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.folder).toBe(ovena);
      expect(result.files.map((file) => file.name)).toEqual(["report.pdf"]);
    }
  });

  it("forgives a small misspelling, finding 'Ovenna' when the user types 'ovena'", async () => {
    const h = await home();
    const ovenna = join(h, "Desktop", "Ovenna");
    await mkdir(ovenna, { recursive: true });
    await writeFile(join(ovenna, "wallet.pdf"), "x".repeat(10));
    const result = await foundInFolder("find ovena folder on desktop", places(h), h);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.folder).toBe(ovenna);
      expect(result.files.map((file) => file.name)).toEqual(["wallet.pdf"]);
    }
  });

  it("lands on the right folder from a whole sentence that names a file", async () => {
    const h = await home();
    const ovena = join(h, "Downloads", "Ovena");
    await mkdir(ovena, { recursive: true });
    await writeFile(join(ovena, "Ovenna Digital Wallet Documentation.pdf"), "x".repeat(10));
    await writeFile(join(ovena, "notes.txt"), "y");
    const result = await foundInFolder("in downloads in folder Ovena the file Ovenna Digital Wallet Documentation", places(h), h);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.folder).toBe(ovena);
      expect(result.files.map((file) => file.name)).toContain("Ovenna Digital Wallet Documentation.pdf");
    }
  });
});

describe("listing the folders for the brain to choose from, and reading the one it picks", () => {
  it("lists real folders by name and path, then reads the chosen one straight", async () => {
    const h = await home();
    await mkdir(join(h, "Desktop", "Ovenna"), { recursive: true });
    await writeFile(join(h, "Desktop", "Ovenna", "wallet.pdf"), "x");
    await mkdir(join(h, "Downloads", "Reports"), { recursive: true });

    const choices = await folderChoices(places(h));
    const names = choices.map((choice) => choice.name);
    expect(names).toContain("Ovenna");
    expect(names).toContain("Reports");

    const ovenna = choices.find((choice) => choice.name === "Ovenna");
    expect(ovenna).toBeDefined();
    const read = await readFolderAt(ovenna?.path ?? "", "ovena");
    expect(read.ok).toBe(true);
    expect(read.ok && read.files.map((file) => file.name)).toEqual(["wallet.pdf"]);
  });
});

describe("reading a found file into an understanding", () => {
  it("reads a text file and gives its shape and a snippet from the real content", async () => {
    const h = await home();
    const folder = join(h, "Documents");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "notes.md"), "# Plan\n\nFirst line here\nSecond line");
    const result = await understand(join(folder, "notes.md"), places(h));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sense.kind).toBe("doc");
      expect(result.sense.parts).toContain("line");
      expect(result.sense.snippet).toContain("Plan");
    }
  });

  it("names an image without reading its bytes, and refuses an unknown kind or a file outside the home folders", async () => {
    const h = await home();
    const folder = join(h, "Downloads");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "logo.png"), "x");
    await writeFile(join(folder, "data.zip"), "x");
    const image = await understand(join(folder, "logo.png"), places(h));
    expect(image.ok).toBe(true);
    if (image.ok) {
      expect(image.sense.kind).toBe("image");
    }
    expect((await understand(join(folder, "data.zip"), places(h))).ok).toBe(false);
    expect((await understand("/etc/hosts", places(h))).ok).toBe(false);
  });
});

describe("the folders VENOM looks in", () => {
  it("puts Windows' own Desktop first, even when it lives in OneDrive, and finds a folder there", async () => {
    const h = await home();
    const oneDrive = join(h, "OneDrive - Company", "Desktop");
    const ovena = join(oneDrive, "Ovena");
    await mkdir(ovena, { recursive: true });
    await writeFile(join(ovena, "wallet.pdf"), "x".repeat(10));
    const looked = knownPlaces([join(h, "Downloads"), join(h, "Documents"), oneDrive, ""], h);
    expect(looked).toEqual([join(h, "Downloads"), join(h, "Documents"), oneDrive, join(h, "Desktop")]);
    const result = await foundInFolder("ovena folder on desktop", looked, h);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.folder).toBe(ovena);
    }
    expect((await foundInFolder("ovena folder on desktop", places(h), h)).ok).toBe(false);
    expect((await folderChoices(looked)).map((choice) => choice.name)).toContain("Ovena");
  });
});
