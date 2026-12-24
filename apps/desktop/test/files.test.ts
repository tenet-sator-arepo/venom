import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { screenLimits } from "@venom/contracts";
import ExcelJS from "exceljs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { homePlaces, readNamed } from "../src/main/files.ts";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "venom-files-"));
  await Promise.all(homePlaces(home).map((place) => mkdir(place, { recursive: true })));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function participants(path: string): Promise<void> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Participants");
  sheet.addRows([
    ["Institution", "BIC"],
    ["Umwalimu SACCO", "UMWARWRW"],
    ["Bank of Kigali", "BKIGRWRW"],
    ["Zigama Credit and Savings Society", "ZCSSRWRW"],
    ["Ejo Heza SACCO Ltd", "EJOHRWRW"],
  ]);
  book.addWorksheet("Notes").addRow(["Updated", "December"]);
  await book.xlsx.writeFile(path);
}

describe("reading a file straight from the disk", () => {
  it("finds a workbook by part of its name and gives every sheet and row as text", async () => {
    await participants(join(home, "Downloads", "Participants_BIC.xlsx"));

    const read = await readNamed("Participants_BIC", homePlaces(home));

    expect(read.kind).toBe("read");
    if (read.kind !== "read") {
      return;
    }
    expect(read.summary).toBe('Read "Participants_BIC.xlsx" straight from the disk: 2 sheets, 6 rows.');
    expect(read.reading.cut).toBe(false);
    expect(read.reading.file).toBe(join(home, "Downloads", "Participants_BIC.xlsx"));
    expect(read.reading.text.split("\n")).toEqual([
      'Sheet "Participants", 5 rows:',
      "1: Institution | BIC",
      "2: Umwalimu SACCO | UMWARWRW",
      "3: Bank of Kigali | BKIGRWRW",
      "4: Zigama Credit and Savings Society | ZCSSRWRW",
      "5: Ejo Heza SACCO Ltd | EJOHRWRW",
      "",
      'Sheet "Notes", 1 row:',
      "1: Updated | December",
    ]);
  });

  it("prefers the exact name, then the newest file, searches folders inside, and never reads Office's lock files", async () => {
    const reports = join(home, "Documents", "Work", "2026");
    await mkdir(reports, { recursive: true });
    await writeFile(join(reports, "sales.csv"), "month,total\nNovember,10\n");
    await writeFile(join(home, "Desktop", "sales summary.csv"), "old\n");
    await writeFile(join(home, "Downloads", "sales summary.txt"), "new\n");
    await writeFile(join(home, "Downloads", "~$sales.csv"), "lock");
    await utimes(join(home, "Desktop", "sales summary.csv"), new Date("2026-01-01"), new Date("2026-01-01"));

    const exact = await readNamed("sales.csv", homePlaces(home));
    const newest = await readNamed("sales summary", homePlaces(home));

    expect(exact.kind === "read" && [exact.reading.file, exact.reading.text, exact.summary]).toEqual([join(reports, "sales.csv"), "month,total\nNovember,10\n", 'Read "sales.csv" straight from the disk: 3 lines.']);
    expect(newest.kind === "read" && newest.reading.text).toBe("new\n");
  });

  it("reads a full path only inside Downloads, Documents or Desktop", async () => {
    const inside = join(home, "Documents", "plan.md");
    await writeFile(inside, "# Plan\n");
    await writeFile(join(home, "secrets.txt"), "private");

    const kept = await readNamed(inside, homePlaces(home));
    const outside = await readNamed(join(home, "secrets.txt"), homePlaces(home));

    expect(kept.kind === "read" && kept.reading.text).toBe("# Plan\n");
    expect(outside.kind).toBe("unread");
  });

  it("cuts a very long file and says so", async () => {
    await writeFile(join(home, "Downloads", "log.txt"), "x".repeat(screenLimits.readText + 10));

    const read = await readNamed("log", homePlaces(home));

    expect(read.kind === "read" && [read.reading.text.length, read.reading.cut, read.summary]).toEqual([screenLimits.readText, true, 'Read "log.txt" straight from the disk: 1 line, cut short because it is long.']);
  });

  it("says plainly when the file is not there or is a kind it cannot read yet", async () => {
    await writeFile(join(home, "Downloads", "design.psd"), "layers");

    expect(await readNamed("budget 2027", homePlaces(home))).toEqual({ kind: "unread", detail: 'I could not find a file named "budget 2027" in Downloads, Documents or Desktop.' });
    expect(await readNamed("design", homePlaces(home))).toEqual({ kind: "unread", detail: "I cannot read .psd files straight from the disk yet, so open it on the screen instead." });
  });
});
