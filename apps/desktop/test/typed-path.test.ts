import { describe, expect, it } from "vitest";
import { notePath, type Disk } from "../src/main/typed-path.ts";

const home = "C:\\Users\\her\\VENOM Projects";
const project = `${home}\\Novemba Pop Beat 1a2b`;
const beat = `${project}\\midi\\drums.mid`;
const files = [beat, `${project}\\VENOM plan.md`];

const disk: Disk = {
  kind: async (path) => (files.includes(path) ? "file" : files.some((file) => file.startsWith(path.endsWith("\\") ? path : `${path}\\`)) ? "folder" : null),
  list: async (folder) => {
    const inside = files.filter((file) => file.startsWith(`${folder}\\`)).map((file) => file.slice(folder.length + 1));
    return [...new Set(inside.map((rest) => rest.split("\\")[0] ?? ""))].map((name) => ({ name, folder: !inside.includes(name) }));
  },
};

describe("a path before it is typed", () => {
  it("says nothing about a file that is there, or about text that is no path", async () => {
    expect(await notePath(beat, true, disk)).toBeNull();
    expect(await notePath(`"${beat}"`, true, disk)).toBeNull();
    expect(await notePath("Novemba Pop Beat 128", true, disk)).toBeNull();
    expect(await notePath("https://www.bandlab.com/feed", true, disk)).toBeNull();
  });

  it("stops a path whose folder was copied wrong, and gives the real one", async () => {
    const note = await notePath(`${home}\\Novemba Pop Beat 1a2d\\midi\\drums.mid`, true, disk);
    expect(note?.stop).toBe(true);
    expect(note?.words).toContain(`"${beat}"`);
  });

  it("lets a new file be saved, and names the real file when one was meant to be opened", async () => {
    const note = await notePath(`${project}\\drums.mid`, true, disk);
    expect(note?.stop).toBe(false);
    expect(note?.words).toContain("right for saving");
    expect(note?.words).toContain(`"${beat}"`);
  });

  it("never searches a whole drive or the whole user folder", async () => {
    expect((await notePath("C:\\Users\\her\\Music\\song.wav", true, disk))?.words).not.toContain("real file");
  });
});
