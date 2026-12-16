import { pitchOf } from "./pitch.ts";

const pitchKey = "venom.voice.pitch";

export function storedPitch(): number {
  return pitchOf(window.localStorage.getItem(pitchKey));
}

export function keepPitch(pitch: number): void {
  window.localStorage.setItem(pitchKey, String(pitch));
}
