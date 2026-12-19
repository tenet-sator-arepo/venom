import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileKind, folderChoices, foundInFolder, jobFile, knownPlaces, readFolderAt, understand } from "../src/main/files.ts";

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

  it("finds a folder by its name alone, forgiving a small misspelling", async () => {
    const h = await home();
    const ovenna = join(h, "Desktop", "Ovenna");
    await mkdir(ovenna, { recursive: true });
    await writeFile(join(ovenna, "wallet.pdf"), "x".repeat(10));
    for (const typed of ["Ovenna", "ovena", " OVENNA "]) {
      const result = await foundInFolder(typed, places(h), h);
      expect(result.ok && result.folder).toBe(ovenna);
    }
  });

  it("never guesses a folder from single words of a sentence, and leaves the sentence to the brain", async () => {
    const h = await home();
    const ovena = join(h, "Downloads", "Ovena");
    await mkdir(ovena, { recursive: true });
    await writeFile(join(ovena, "Ovenna Digital Wallet Documentation.pdf"), "x");
    await mkdir(join(h, "Desktop", "RSwitch", "Documentation"), { recursive: true });
    await mkdir(join(h, "Desktop", "RSwitch", "Merchant Liquidation"), { recursive: true });
    for (const typed of ["read all files in Documentation folder that is in Rswitch", "read all files in Documentation folder that is in Rswitch folder on desktop"]) {
      expect((await foundInFolder(typed, places(h), h)).ok).toBe(false);
    }
  });
});

describe("listing the folders for the brain to choose from, and reading the one it picks", () => {
  it("names each folder by its path from Downloads, Documents or Desktop, so the brain sees which folder sits inside which", async () => {
    const h = await home();
    await mkdir(join(h, "Desktop", "RSwitch", "Documentation"), { recursive: true });
    await writeFile(join(h, "Desktop", "RSwitch", "Documentation", "spec.pdf"), "x");
    await mkdir(join(h, "Downloads", "Documentation"), { recursive: true });

    const choices = await folderChoices(places(h));
    const names = choices.map((choice) => choice.name);
    expect(names).toEqual(expect.arrayContaining(["Downloads\\Documentation", "Desktop\\RSwitch", "Desktop\\RSwitch\\Documentation"]));

    const chosen = choices.find((choice) => choice.name === "Desktop\\RSwitch\\Documentation");
    const read = await readFolderAt(chosen?.path ?? "", "the Documentation folder in RSwitch");
    expect(read.ok && read.files.map((file) => file.name)).toEqual(["spec.pdf"]);
  });

  it("sends at most the folder limit, the shallow ones first", async () => {
    const h = await home();
    await mkdir(join(h, "Desktop", "Top", "Deep", "Deeper"), { recursive: true });
    await mkdir(join(h, "Documents", "Second"), { recursive: true });
    const choices = await folderChoices(places(h), 2);
    expect(choices.map((choice) => choice.name)).toEqual(["Documents\\Second", "Desktop\\Top"]);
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

describe("reading a job's files whole for the brain to understand", () => {
  it("hands over the full text, not a snippet, and cuts only what is too long", async () => {
    const h = await home();
    const folder = join(h, "Documents");
    await mkdir(folder, { recursive: true });
    const lines = Array.from({ length: 40 }, (_, line) => `Line ${line + 1} of the wallet guide`);
    await writeFile(join(folder, "guide.md"), lines.join("\n"));
    await writeFile(join(folder, "huge.txt"), "word ".repeat(5000));
    const guide = await jobFile(join(folder, "guide.md"), places(h));
    expect(guide).toMatchObject({ name: "guide.md", kind: "doc" });
    expect(guide?.text).toContain("Line 40 of the wallet guide");
    const huge = await jobFile(join(folder, "huge.txt"), places(h));
    expect(huge?.text).toHaveLength(15_000);
    expect(huge?.parts).toContain("only the start read");
  });

  it("names a picture without its bytes and skips files outside her folders or missing", async () => {
    const h = await home();
    const folder = join(h, "Desktop");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "logo.png"), "x");
    expect(await jobFile(join(folder, "logo.png"), places(h))).toEqual({ name: "logo.png", kind: "image", parts: "an image", text: "" });
    expect(await jobFile("/etc/hosts", places(h))).toBeNull();
    expect(await jobFile(join(folder, "gone.pdf"), places(h))).toBeNull();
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
    const result = await foundInFolder("ovena", looked, h);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.folder).toBe(ovena);
    }
    expect((await foundInFolder("ovena", places(h), h)).ok).toBe(false);
    expect((await folderChoices(looked)).map((choice) => choice.name)).toContain("Desktop\\Ovena");
  });
});
