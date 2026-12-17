import { loudness } from "../voice/sound.ts";
import { HeadScene } from "./scene.ts";

export interface KeptHead {
  readonly canvas: HTMLCanvasElement;
  readonly scene: HeadScene;
}

let kept: KeptHead | null = null;

export function keptHead(): KeptHead | null {
  if (kept === null) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "VENOM");
    canvas.className = "absolute inset-0 h-full w-full";
    const scene = HeadScene.on(canvas, () => loudness.now);
    kept = scene === null ? null : { canvas, scene };
  }
  return kept;
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export async function painted(): Promise<void> {
  await kept?.scene.drawn();
  await frame();
  await frame();
}
