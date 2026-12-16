import { chosenMicrophone } from "./consent.ts";
import tap from "./tap.js?url&no-inline";
import { firstThatWorks } from "./trouble.ts";

export const microphoneRate = 16_000;
export const blockMs = 40;

interface Taker {
  readonly take: (block: Float32Array) => void;
  readonly lost: () => void;
}

const takers = new Set<Taker>();
let close: Promise<() => void> | null = null;

const helped = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } as const;
const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as const;
const startMs = 4000;

function waysToOpen(): readonly MediaTrackConstraints[] {
  const chosen = chosenMicrophone();
  const usual = [helped, raw];
  return chosen === null ? usual : [...usual.map((way) => ({ ...way, deviceId: { exact: chosen } })), ...usual];
}

async function start(way: MediaTrackConstraints): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: way });
  const context = new AudioContext({ sampleRate: microphoneRate });
  const shut = () => {
    stream.getTracks().forEach((track) => track.stop());
    void context.close();
  };
  try {
    await context.audioWorklet.addModule(tap);
    const node = new AudioWorkletNode(context, "venom-tap", { numberOfOutputs: 0 });
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new DOMException("No sound arrived from the microphone.", "TimeoutError")), startMs);
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        window.clearTimeout(timer);
        resolve();
        takers.forEach(({ take }) => take(data));
      };
      context.createMediaStreamSource(stream).connect(node);
      context.resume().catch(reject);
    });
  } catch (error) {
    shut();
    throw error;
  }
  stream.getTracks().forEach((track) => {
    track.onended = () => {
      const gone = [...takers];
      takers.clear();
      close = null;
      shut();
      gone.forEach(({ lost }) => lost());
    };
  });
  return shut;
}

function open(): Promise<() => void> {
  return firstThatWorks(waysToOpen(), start, (way, error) => {
    console.warn(`[venom microphone] ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)} with ${JSON.stringify(way)}`);
  });
}

function rest(): void {
  if (takers.size === 0 && close !== null) {
    const closing = close;
    close = null;
    void closing.then((shut) => shut(), () => undefined);
  }
}

export async function takeSound(take: (block: Float32Array) => void, lost: () => void): Promise<() => void> {
  const taker = { take, lost };
  takers.add(taker);
  const leave = () => {
    takers.delete(taker);
    rest();
  };
  close ??= open();
  try {
    await close;
  } catch (error) {
    close = null;
    takers.delete(taker);
    throw error;
  }
  return leave;
}
