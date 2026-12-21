import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Digest, Watched } from "@venom/contracts";
import type { Kept } from "./job-reading.ts";

export interface SavedMemory<T> extends Kept<T> {
  save(): Promise<void>;
}

export type SavedDigests = SavedMemory<Digest>;
export type SavedWatches = SavedMemory<Watched>;

interface Readable<T> {
  safeParse(value: unknown): { readonly success: true; readonly data: T } | { readonly success: false };
}

export function openDigestMemory(file: string, limit = 3000): Promise<SavedDigests> {
  return openSavedMemory(file, Digest, limit);
}

export function openWatchMemory(file: string, limit = 500): Promise<SavedWatches> {
  return openSavedMemory(file, Watched, limit);
}

export async function openSavedMemory<T>(file: string, schema: Readable<T>, limit: number): Promise<SavedMemory<T>> {
  const kept = new Map<string, T>();
  const text = await readFile(file, "utf8").catch(() => "");
  try {
    const parsed: unknown = text === "" ? {} : JSON.parse(text);
    if (parsed !== null && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed)) {
        const read = schema.safeParse(value);
        if (read.success) {
          kept.set(key, read.data);
        }
      }
    }
  } catch {
    kept.clear();
  }
  let changed = false;
  return {
    recall(key) {
      return kept.get(key);
    },
    keep(key, value) {
      kept.delete(key);
      kept.set(key, value);
      while (kept.size > limit) {
        const oldest = kept.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        kept.delete(oldest);
      }
      changed = true;
    },
    async save() {
      if (!changed) {
        return;
      }
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(Object.fromEntries(kept)), "utf8");
      changed = false;
    },
  };
}
