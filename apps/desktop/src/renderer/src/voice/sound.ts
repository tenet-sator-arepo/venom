import { clamp } from "../head/skull.ts";
import { blockMs, microphoneRate, takeSound } from "./microphone.ts";
import { stretched } from "./pitch.ts";
import { storedPitch } from "./saved-pitch.ts";
import { MutedError } from "./trouble.ts";
import { Turn, turnLimits } from "./turn.ts";

const before = 15;

export const loudness = { now: 0 };

function hush(block: Float32Array): number {
  return Math.sqrt(block.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, block.length));
}

function show(strength: number, gain: number): void {
  loudness.now = loudness.now * 0.5 + clamp(strength * gain, 0, 1) * 0.5;
}

function follow(node: AudioNode, context: AudioContext): () => void {
  const meter = context.createAnalyser();
  meter.fftSize = 1024;
  node.connect(meter);
  const samples = new Float32Array(meter.fftSize);
  const timer = window.setInterval(() => {
    meter.getFloatTimeDomainData(samples);
    show(hush(samples), 6);
  }, blockMs);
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

function joined(blocks: readonly Float32Array[]): Float32Array {
  const whole = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
  let at = 0;
  for (const block of blocks) {
    whole.set(block, at);
    at += block.length;
  }
  return whole;
}

export async function record(signal: AbortSignal, pauseMs: number = turnLimits.pauseMs): Promise<Float32Array | null> {
  const blocks: Float32Array[] = [];
  const turn = new Turn(pauseMs);
  let leave: (() => void) | null = null;
  let loudest = 0;
  try {
    const said = await new Promise<boolean>((resolve, reject) => {
      signal.addEventListener("abort", () => resolve(false), { once: true });
      takeSound(
        (block) => {
          const strength = hush(block);
          show(strength, 9);
          loudest = Math.max(loudest, strength);
          blocks.push(block);
          const state = turn.hear(strength, blockMs);
          if (state === "waiting") {
            blocks.splice(0, blocks.length - before);
          } else if (state === "quiet" && loudest === 0) {
            reject(new MutedError("The microphone gives only silence."));
          } else if (state !== "speaking") {
            resolve(state === "said");
          }
        },
        () => reject(new Error("The microphone went away.")),
      ).then((stop) => {
        leave = stop;
        if (signal.aborted) {
          stop();
        }
      }, reject);
    });
    return said ? joined(blocks) : null;
  } finally {
    (leave as (() => void) | null)?.();
    loudness.now = 0;
  }
}

export async function listen(signal: AbortSignal): Promise<string | null> {
  const samples = await record(signal);
  return samples === null ? null : coded(wavOf(samples, microphoneRate));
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
    const unfollow = follow(source, context);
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
