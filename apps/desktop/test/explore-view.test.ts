import type { Comprehension, Skill } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import type { ExploredSource } from "../src/shared/bridge.ts";
import { momentPlace, orbits, readyKeys, readyPaths, rowCounts, rowTone, sameEntry, seconds, shownRows, skillsInUse, stateWords, stepsOfMoment, stepTags, withoutFailed, type ExploreRow } from "../src/renderer/src/explore-view.ts";

const blank = { paths: [], moments: [], heard: null, length: null, found: [] };

const video: ExploredSource = { ...blank, key: "link:https://youtu.be/beat", kind: "video", name: "https://youtu.be/beat", title: "How to make a beat in BandLab.", detail: "8:48 · watched, 2 moments", ref: "https://youtu.be/beat", length: "8:48", moments: [{ at: "0:42", seen: "The plus button", said: "" }, { at: "1:30", seen: "BandLab Sounds", said: "" }] };
const page: ExploredSource = { ...blank, key: "page:https://www.bandlab.com/learn", kind: "page", name: "BandLab basics", title: "BandLab basics", detail: "bandlab.com · a web page", ref: "https://www.bandlab.com/learn" };
const folder: ExploredSource = { ...blank, key: "folder:C:\\Users\\me\\Downloads\\lofi-pack", kind: "folder", name: "lofi-pack", title: "lofi-pack", detail: "2 files", ref: "C:\\Users\\me\\Downloads\\lofi-pack", paths: ["C:\\Users\\me\\Downloads\\lofi-pack\\kick.wav", "C:\\Users\\me\\Downloads\\lofi-pack\\notes.md"] };
const search: ExploredSource = { ...blank, key: "search:lo-fi chords", kind: "search", name: "lo-fi chords", title: "Searched the web: lo-fi chords", detail: "1 page found", ref: "lo-fi chords" };

const row = (id: string, source: ExploredSource | null, state: ExploreRow["state"] = "ready", entry = source?.ref ?? id): ExploreRow => ({ id, entry, state, source, reason: state === "trouble" ? "It did not load." : null });

const rows: readonly ExploreRow[] = [row("1", video), row("2", page), row("3", folder), row("4", search), row("5", null, "working", "https://youtu.be/next"), row("6", null, "trouble", "https://gone.example.com")];

const understood: Comprehension = {
  goal: "A lo-fi beat.",
  steps: ["Start a track.", "Add drums.", "Use the samples.", "Export it."],
  deliverable: "A WAV file",
  sure: 70,
  files: [],
  open: [],
  reply: null,
  look: [],
  sources: [
    { step: 1, name: "https://youtu.be/beat", at: "0:42" },
    { step: 2, name: "https://youtu.be/beat", at: "1:30" },
    { step: 2, name: "BandLab basics", at: "" },
    { step: 3, name: "notes.md", at: "" },
  ],
  missing: [],
  sureness: { job: 90, sources: 75, steps: 58 },
};

describe("the rows in Explore", () => {
  it("gives each kind its own colour, even before VENOM has explored it", () => {
    expect(rows.map(rowTone)).toEqual(["video", "page", "folder", "venom", "video", "page"]);
  });

  it("filters by kind, puts files with folders, and keeps every row under All", () => {
    expect(shownRows(rows, "all")).toHaveLength(6);
    expect(shownRows(rows, "video").map((each) => each.id)).toEqual(["1", "5"]);
    expect(shownRows(rows, "folder").map((each) => each.id)).toEqual(["3"]);
  });

  it("says in one word where each row is", () => {
    expect(rows.map(stateWords)).toEqual(["Watched", "Read", "Found", "Searched", "Watching", "Couldn't"]);
  });

  it("hands understanding the watched and read things by key, the folder files by path, and counts no search as a source", () => {
    expect(readyKeys(rows)).toEqual([video.key, page.key]);
    expect(readyPaths(rows)).toEqual(folder.paths);
    expect(rowCounts(rows)).toEqual({ sources: 5, ready: 3, trouble: 1 });
  });

  it("knows a link it already has, whatever the case", () => {
    expect(sameEntry(rows, "HTTPS://YOUTU.BE/BEAT")).toBe(true);
    expect(sameEntry(rows, "https://youtu.be/other")).toBe(false);
  });

  it("lets her try again what did not work, in place of the failed row", () => {
    expect(sameEntry(rows, "https://gone.example.com")).toBe(false);
    expect(withoutFailed(rows, " HTTPS://gone.example.com ").map((each) => each.id)).toEqual(["1", "2", "3", "4", "5"]);
    expect(withoutFailed(rows, "https://youtu.be/beat")).toHaveLength(rows.length);
  });
});

describe("moments on the video strip", () => {
  it("reads minutes and hours, and places a moment along the video", () => {
    expect(seconds("8:48")).toBe(528);
    expect(seconds("1:02:03")).toBe(3723);
    expect(seconds("soon")).toBeNull();
    expect(momentPlace("4:24", "8:48")).toBe(50);
    expect(momentPlace("0:42", null)).toBeNull();
  });
});

describe("where each step comes from", () => {
  it("tags a step with the video moment, the page and the file it came from", () => {
    expect(stepTags(understood, rows, 1)).toEqual([{ tone: "video", label: "▶ 0:42" }]);
    expect(stepTags(understood, rows, 2)).toEqual([
      { tone: "video", label: "▶ 1:30" },
      { tone: "page", label: "BandLab basics" },
    ]);
    expect(stepTags(understood, rows, 3)).toEqual([{ tone: "folder", label: "lofi-pack" }]);
    expect(stepTags(understood, rows, 4)).toEqual([]);
  });

  it("links a moment to the steps it fed", () => {
    expect(stepsOfMoment(understood, video, "1:30")).toEqual([2]);
    expect(stepsOfMoment(null, video, "1:30")).toEqual([]);
  });

  it("puts the job and each ready source around the core, but never a search", () => {
    expect(orbits(rows, understood).map((orbit) => [orbit.tone, orbit.note])).toEqual([
      ["venom", "90%"],
      ["video", "8:48"],
      ["page", "bandlab.com"],
      ["folder", "2 files"],
    ]);
  });
});

describe("skills in use", () => {
  it("shows only the skills learned from what this job explored", () => {
    const skill = (name: string, ref: string): Skill => ({ id: `0199d2a0-7c1e-7a3b-9f2d-1a2b3c4d5e${name.length}`, name, purpose: "x", steps: ["a"], tricks: [], sources: [{ kind: "video", ref, title: name }], version: 1, created_at: "2026-12-23T05:00:00Z", updated_at: "2026-12-23T05:00:00Z" });
    const beat = skill("Make a beat", "https://youtu.be/beat");
    expect(skillsInUse([beat, skill("Pivot tables", "https://youtu.be/pivot")], rows)).toEqual([beat]);
  });
});
