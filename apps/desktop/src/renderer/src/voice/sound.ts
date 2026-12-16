import { clamp } from "../head/skull.ts";
import { stretched } from "./pitch.ts";
import { storedPitch } from "./saved-pitch.ts";
import { Turn, turnLimits } from "./turn.ts";

const wavRate = 16_000;

export const loudness = { now: 0 };

function follow(node: AudioNode, context: AudioContext, gain: number, heard: (strength: number, passedMs: number) => void): () => void {
  const meter = context.createAnalyser();
  meter.fftSize = 1024;
  node.connect(meter);
  const samples = new Float32Array(meter.fftSize);
  let before = performance.now();
  const timer = window.setInterval(() => {
    const now = performance.now();
    meter.getFloatTimeDomainData(samples);
    const strength = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
    loudness.now = loudness.now * 0.5 + clamp(strength * gain, 0, 1) * 0.5;
    heard(strength, now - before);
    before = now;
  }, turnLimits.everyMs);
  return () => {
    window.clearInterval(timer);
    meter.disconnect();
    loudness.now = 0;
  };
}

function coded(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) {
    text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(text);
}

export function wavOf(samples: Float32Array, rate: number): Uint8Array {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const words = (at: number, text: string) => [...text].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  words(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  words(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  words(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, clamp(sample, -1, 1) * 32_767, true));
  return new Uint8Array(view.buffer);
}

export async function listen(signal: AbortSignal): Promise<string | null> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const context = new AudioContext({ sampleRate: wavRate });
  const pieces: Blob[] = [];
  try {
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = ({ data }) => pieces.push(data);
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    const turn = new Turn();
    const said = await new Promise<boolean>((resolve) => {
      const done = (spoke: boolean) => {
        unfollow();
        signal.removeEventListener("abort", leave);
        resolve(spoke);
      };
      const leave = () => done(false);
      const unfollow = follow(context.createMediaStreamSource(stream), context, 9, (strength, passedMs) => {
        const state = turn.hear(strength, passedMs);
        if (state === "said" || state === "quiet") {
          done(state === "said");
        }
      });
      signal.addEventListener("abort", leave);
      recorder.start();
      if (signal.aborted) {
        leave();
      }
    });
    recorder.stop();
    await stopped;
    if (!said) {
      return null;
    }
    const voice = await context.decodeAudioData(await new Blob(pieces).arrayBuffer());
    return coded(wavOf(voice.getChannelData(0), voice.sampleRate));
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    await context.close();
  }
}

export async function play(audio: string, signal: AbortSignal): Promise<void> {
  const context = new AudioContext();
  try {
    const bytes = Uint8Array.from(atob(audio), (letter) => letter.charCodeAt(0));
    const voice = await context.decodeAudioData(bytes.buffer);
    const pitch = storedPitch();
    const samples = stretched(voice.getChannelData(0), voice.sampleRate, pitch);
    const sound = context.createBuffer(1, samples.length, voice.sampleRate);
    sound.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = sound;
    source.playbackRate.value = pitch;
    source.connect(context.destination);
    if (signal.aborted) {
      return;
    }
    const unfollow = follow(source, context, 6, () => undefined);
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      signal.addEventListener("abort", () => source.stop(), { once: true });
      source.start();
    });
    unfollow();
  } finally {
    await context.close();
  }
}
