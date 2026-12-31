import { readdir, stat } from "node:fs/promises";
import { win32 } from "node:path";

export interface Entry {
  readonly name: string;
  readonly folder: boolean;
}

export interface Disk {
  readonly kind: (path: string) => Promise<"file" | "folder" | null>;
  readonly list: (folder: string) => Promise<readonly Entry[]>;
}

export interface PathNote {
  readonly stop: boolean;
  readonly words: string;
}

const filePath = /^[A-Za-z]:\\[^<>:"|?*\r\n]+\.\w{1,8}$/u;
const longest = 400;
const shallowest = 4;
const deepest = 4;
const mostEntries = 3000;
const skipped: ReadonlySet<string> = new Set(["node_modules", ".git", ".venv", "AppData"]);

export const thisDisk: Disk = {
  kind: async (path) => {
    const known = await stat(path).catch(() => null);
    return known === null ? null : known.isDirectory() ? "folder" : "file";
  },
  list: async (folder) => (await readdir(folder, { withFileTypes: true }).catch(() => [])).map((entry) => ({ name: entry.name, folder: entry.isDirectory() })),
};

async function standing(path: string, disk: Disk): Promise<string> {
  const above = win32.dirname(path);
  return above === path || (await disk.kind(above)) === "folder" ? above : standing(above, disk);
}

async function filesUnder(root: string, disk: Disk): Promise<string[]> {
  const found: string[] = [];
  let level = [root];
  let seen = 0;
  for (let depth = 0; depth < deepest && level.length > 0 && seen < mostEntries; depth += 1) {
    const next: string[] = [];
    for (const folder of level) {
      const entries = await disk.list(folder);
      seen += entries.length;
      for (const entry of entries) {
        if (!entry.folder) {
          found.push(win32.join(folder, entry.name));
        } else if (!skipped.has(entry.name)) {
          next.push(win32.join(folder, entry.name));
        }
      }
      if (seen >= mostEntries) {
        break;
      }
    }
    level = next;
  }
  return found;
}

async function nearest(path: string, root: string, disk: Disk): Promise<string | null> {
  if (root.split("\\").filter(Boolean).length < shallowest) {
    return null;
  }
  const files = await filesUnder(root, disk);
  const name = win32.basename(path).toLowerCase();
  const ending = win32.extname(path).toLowerCase();
  return files.find((file) => win32.basename(file).toLowerCase() === name) ?? files.find((file) => win32.extname(file).toLowerCase() === ending) ?? null;
}

export async function notePath(text: string, enter: boolean, disk: Disk = thisDisk): Promise<PathNote | null> {
  const path = text.trim().replace(/^"(.*)"$/u, "$1");
  if (path.length > longest || !filePath.test(path) || (await disk.kind(path)) !== null) {
    return null;
  }
  const root = await standing(path, disk);
  const real = await nearest(path, root, disk);
  const instead = real === null ? "" : ` The real file here is "${real}".`;
  if (root !== win32.dirname(path) && enter) {
    return { stop: true, words: real === null ? `I typed nothing, because of this path only "${root}" exists.` : `I typed nothing, because the folder in this path does not exist.${instead}` };
  }
  return { stop: false, words: `No file has this path yet: right for saving, wrong for opening.${instead}` };
}
