import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Digest } from "@venom/contracts";
import type { DigestMemory } from "./job-reading.ts";

export interface SavedDigests extends DigestMemory {
  save(): Promise<void>;
}

export async function openDigestMemory(file: string, limit = 3000): Promise<SavedDigests> {
  const kept = new Map<string, Digest>();
  const text = await readFile(file, "utf8").catch(() => "");
  try {
    const parsed: unknown = text === "" ? {} : JSON.parse(text);
    if (parsed !== null && typeof parsed === "object") {
      for (const [key, value] of Object.entries(parsed)) {
        const digest = Digest.safeParse(value);
        if (digest.success) {
          kept.set(key, digest.data);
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
    keep(key, digest) {
      kept.delete(key);
      kept.set(key, digest);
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
