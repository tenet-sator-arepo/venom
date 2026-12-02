import { nativeImage, Tray, type NativeImage } from "electron";
import type { TrayMark } from "./companion.ts";

const side = 32;
const dot = { x: 25, y: 25, radius: 6 } as const;
const green = [0x5c, 0xf2, 0x1f, 0xff] as const;
const rim = [0x05, 0x09, 0x06, 0xff] as const;

function withDot(base: NativeImage): NativeImage {
  const pixels = Buffer.from(base.toBitmap());
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const distance = Math.hypot(x - dot.x, y - dot.y);
      if (distance > dot.radius + 1.5) {
        continue;
      }
      const color = distance <= dot.radius ? green : rim;
      pixels.set(color, (y * side + x) * 4);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: side, height: side });
}

export class VenomTray {
  readonly #tray: Tray;
  readonly #plain: NativeImage;
  readonly #news: NativeImage;

  constructor(iconPath: string, onClick: () => void) {
    this.#plain = nativeImage.createFromPath(iconPath).resize({ width: side, height: side, quality: "best" });
    this.#news = withDot(this.#plain);
    this.#tray = new Tray(this.#plain);
    this.#tray.setToolTip("VENOM");
    this.#tray.on("click", onClick);
  }

  mark(mark: TrayMark, words: string): void {
    if (this.#tray.isDestroyed()) {
      return;
    }
    this.#tray.setImage(mark === "news" ? this.#news : this.#plain);
    this.#tray.setToolTip(words);
  }

  destroy(): void {
    if (!this.#tray.isDestroyed()) {
      this.#tray.destroy();
    }
  }
}
