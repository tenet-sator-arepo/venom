import type { BuildView, CoverNotice } from "../../shared/build-view.ts";
import type { BoxLook } from "./box-model.ts";
import { boxColor } from "./world-view.ts";

export function buildLook(name: string, tone: number, build: BuildView | null, key: BoxLook["key"]): BoxLook {
  const parts = build?.parts ?? [];
  return { name, ...boxColor(tone), pieces: Math.max(1, parts.reduce((sum, part) => sum + part.total, 0)), finished: parts.reduce((sum, part) => sum + part.done, 0), working: key.tone === "go", percent: build?.percent ?? 0, key };
}

export function noticeLook({ name, tone, build }: CoverNotice): BoxLook {
  return buildLook(name, tone, build, { word: "Next", press: null, tone: "go" });
}
