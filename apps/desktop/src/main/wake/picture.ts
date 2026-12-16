export const picture = { rate: 16_000, hop: 160, window: 512, bands: 32, tall: 76, stride: 8 } as const;

const spoken = 400;
const lowest = 60;
const highest = 3800;
const half = picture.window / 2;

const hann = Float64Array.from({ length: picture.window }, (_, index) => {
  const at = index - (picture.window - spoken) / 2;
  return at < 0 || at >= spoken ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * at) / spoken);
});

const step = 200 / 3;
const bend = Math.log(6.4) / 27;

function toMel(hertz: number): number {
  return hertz < 1000 ? hertz / step : 15 + Math.log(hertz / 1000) / bend;
}

function toHertz(mel: number): number {
  return mel < 15 ? mel * step : 1000 * Math.exp(bend * (mel - 15));
}

const bands = (() => {
  const from = toMel(lowest);
  const edges = Array.from({ length: picture.bands + 2 }, (_, index) => toHertz(from + ((toMel(highest) - from) * index) / (picture.bands + 1)));
  return Array.from({ length: picture.bands }, (_, band) => {
    const [left, middle, right] = [edges[band] ?? 0, edges[band + 1] ?? 0, edges[band + 2] ?? 0];
    const weights: { readonly bin: number; readonly weight: number }[] = [];
    for (let bin = 0; bin <= half; bin += 1) {
      const hertz = (bin * picture.rate) / picture.window;
      const rise = Math.min((hertz - left) / (middle - left), (right - hertz) / (right - middle));
      if (rise > 0) {
        weights.push({ bin, weight: (rise * 2) / (right - left) });
      }
    }
    return weights;
  });
})();

const cosines = Float64Array.from({ length: half }, (_, index) => Math.cos((-2 * Math.PI * index) / picture.window));
const sines = Float64Array.from({ length: half }, (_, index) => Math.sin((-2 * Math.PI * index) / picture.window));

function transform(real: Float64Array, imaginary: Float64Array): void {
  const size = real.length;
  for (let index = 1, swap = 0; index < size; index += 1) {
    let bit = size >> 1;
    for (; (swap & bit) !== 0; bit >>= 1) {
      swap ^= bit;
    }
    swap ^= bit;
    if (index < swap) {
      const held = real[index] ?? 0;
      real[index] = real[swap] ?? 0;
      real[swap] = held;
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    for (let turn = 0; turn < length / 2; turn += 1) {
      const cosine = cosines[(turn * size) / length] ?? 1;
      const sine = sines[(turn * size) / length] ?? 0;
      for (let at = turn; at < size; at += length) {
        const other = at + length / 2;
        const upReal = real[at] ?? 0;
        const upImaginary = imaginary[at] ?? 0;
        const lowReal = real[other] ?? 0;
        const lowImaginary = imaginary[other] ?? 0;
        const turnedReal = lowReal * cosine - lowImaginary * sine;
        const turnedImaginary = lowReal * sine + lowImaginary * cosine;
        real[at] = upReal + turnedReal;
        imaginary[at] = upImaginary + turnedImaginary;
        real[other] = upReal - turnedReal;
        imaginary[other] = upImaginary - turnedImaginary;
      }
    }
  }
}

export function rowOf(samples: Float32Array): Float32Array {
  const real = new Float64Array(picture.window);
  for (let index = 0; index < picture.window; index += 1) {
    real[index] = (samples[index] ?? 0) * 32_767 * (hann[index] ?? 0);
  }
  const imaginary = new Float64Array(picture.window);
  transform(real, imaginary);
  return Float32Array.from(bands, (weights) => {
    let power = 0;
    for (const { bin, weight } of weights) {
      power += weight * ((real[bin] ?? 0) ** 2 + (imaginary[bin] ?? 0) ** 2);
    }
    return Math.log10(Math.max(1, power)) + 2;
  });
}

export function strengthOf(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}
