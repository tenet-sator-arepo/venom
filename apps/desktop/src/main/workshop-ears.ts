import type { Watched, WatchRequest } from "@venom/contracts";
import { watchedText } from "./job-reading.ts";

export interface Wanted {
  readonly goal: string;
  readonly seconds: number;
}

export interface Recorded {
  readonly video: string;
  readonly sound: boolean;
  readonly peak: number;
  readonly level: number;
}

export type Listen = (wanted: Wanted, signal: AbortSignal) => Promise<{ readonly words: string }>;

export interface EarsOptions {
  readonly record: (seconds: number, signal: AbortSignal) => Promise<Recorded | null>;
  readonly watch: (asked: Omit<WatchRequest, "request_id">) => Promise<Watched | null>;
}

const silentPeak = 0.003;
const clippedPeak = 0.99;
const heardRoom = 4000;

export const deafWords = "VENOM could not record the sound of the computer, so nothing was heard. Go on with what can be seen and measured, and say in done that the sound was not heard.";

const decibels = (value: number): string => `${(20 * Math.log10(Math.max(value, 0.00001))).toFixed(1)} dB`;

function question({ goal, seconds }: Wanted): string {
  return [
    `VENOM is working on this computer and recorded ${seconds} seconds of its own screen together with the sound the computer played. It listens to judge its own work.`,
    `What it wants to know: ${goal}`,
    "In about, answer that first: what really sounds, and how good it is, judged strictly by the standard of this kind of work, with what is wrong or missing and what to change. For music, name the instruments you hear, the rhythm, whether everything is in time and in tune, the balance and how it feels. In moments, say when each thing is heard. Never praise what you did not hear.",
  ]
    .join("\n")
    .slice(0, 4000);
}

export function earsOf({ record, watch }: EarsOptions): Listen {
  return async (wanted, signal) => {
    const recorded = await record(wanted.seconds, signal).catch(() => null);
    if (recorded === null || !recorded.sound) {
      return { words: deafWords };
    }
    if (recorded.peak < silentPeak) {
      return { words: `Listened for ${wanted.seconds} seconds: the computer played no sound at all. Nothing was playing, it was muted, or the track is empty. Start the playback first, then listen again.` };
    }
    const measured = `Listened for ${wanted.seconds} seconds. Measured: loudest point ${decibels(recorded.peak)}, usual level ${decibels(recorded.level)}${recorded.peak >= clippedPeak ? ", so it is too loud and may distort" : ""}.`;
    const watched = signal.aborted ? null : await watch({ job: question(wanted), name: "The screen and sound of this computer", video: recorded.video }).catch(() => null);
    return { words: watched === null ? `${measured} There was sound, but the listening model did not answer, so how it sounds is not known.` : `${measured} ${watchedText(watched)}`.slice(0, heardRoom) };
  };
}
