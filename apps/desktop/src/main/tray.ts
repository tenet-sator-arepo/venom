import { nativeImage, Tray, type NativeImage } from "electron";
import type { TrayMark } from "./companion.ts";

const side = 32;
const newsDot = { x: 25, y: 25 } as const;
const earDot = { x: 7, y: 25 } as const;
const radius = 6;
const green = [0x5c, 0xf2, 0x1f, 0xff] as const;
const rim = [0x05, 0x09, 0x06, 0xff] as const;

function withDot(base: NativeImage, dot: { readonly x: number; readonly y: number }): NativeImage {
  const pixels = Buffer.from(base.toBitmap());
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const distance = Math.hypot(x - dot.x, y - dot.y);
      if (distance > radius + 1.5) {
        continue;
      }
      const color = distance <= radius ? green : rim;
      pixels.set(color, (y * side + x) * 4);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: side, height: side });
}

export class VenomTray {
  readonly #tray: Tray;
  readonly #looks: Readonly<Record<TrayMark, { readonly still: NativeImage; readonly hearing: NativeImage }>>;
  #mark: TrayMark = "plain";
  #words = "VENOM";
  #hearing = false;

  constructor(iconPath: string, onClick: () => void) {
    const plain = nativeImage.createFromPath(iconPath).resize({ width: side, height: side, quality: "best" });
    const news = withDot(plain, newsDot);
    this.#looks = { plain: { still: plain, hearing: withDot(plain, earDot) }, news: { still: news, hearing: withDot(news, earDot) } };
    this.#tray = new Tray(plain);
    this.#show();
    this.#tray.on("click", onClick);
  }

  mark(mark: TrayMark, words: string): void {
    this.#mark = mark;
    this.#words = words;
    this.#show();
  }

  hearing(on: boolean): void {
    this.#hearing = on;
    this.#show();
  }

  #show(): void {
    if (!this.#tray.isDestroyed()) {
      const look = this.#looks[this.#mark];
      this.#tray.setImage(this.#hearing ? look.hearing : look.still);
      this.#tray.setToolTip(this.#hearing ? `${this.#words} · Microphone on, listening for my name` : this.#words);
    }
  }

  destroy(): void {
    if (!this.#tray.isDestroyed()) {
      this.#tray.destroy();
    }
  }
}
