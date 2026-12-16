import { clamp } from "../head/skull.ts";

export const pitchRange = { lowest: 0.68, highest: 1.6, usual: 0.9, step: 0.02 } as const;

export function pitchOf(saved: string | null): number {
  const pitch = saved === null ? Number.NaN : Number(saved);
  return Number.isFinite(pitch) ? clamp(pitch, pitchRange.lowest, pitchRange.highest) : pitchRange.usual;
}

export function stretched(samples: Float32Array, rate: number, longer: number): Float32Array<ArrayBuffer> {
  const hop = Math.round(rate * 0.02);
  const frame = hop * 2;
  const reach = Math.round(rate * 0.009);
  const last = Math.max(0, samples.length - frame - 1);
  const out = new Float32Array(Math.ceil(samples.length * longer) + frame);
  const at = (index: number) => samples[index] ?? 0;
  let from = 0;
  for (let start = 0; start + frame < out.length; start += hop) {
    const wanted = clamp(Math.round(start / longer), 0, last);
    let best = wanted;
    let closest = Number.NEGATIVE_INFINITY;
    for (let shift = start === 0 ? reach + 1 : -reach; shift <= reach; shift += 3) {
      const candidate = wanted + shift;
      if (candidate < 0 || candidate > last) {
        continue;
      }
      let match = 0;
      for (let index = 0; index < hop; index += 4) {
        match += at(candidate + index) * at(from + hop + index);
      }
      if (match > closest) {
        closest = match;
        best = candidate;
      }
    }
    for (let index = 0; index < frame; index += 1) {
      out[start + index] = (out[start + index] ?? 0) + at(best + index) * (0.5 - 0.5 * Math.cos((2 * Math.PI * index) / frame));
    }
    from = best;
  }
  return out;
}
