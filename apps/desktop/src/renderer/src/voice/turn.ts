export const turnLimits = { patienceMs: 8000, pauseMs: 1100, shortestMs: 200, longestMs: 40_000, remembered: 30 } as const;

export type TurnState = "waiting" | "speaking" | "said" | "quiet";

export class Turn {
  readonly #pauseMs: number;
  readonly #recent: number[] = [];
  #waited = 0;
  #voiced = 0;
  #silent = 0;
  #length = 0;

  constructor(pauseMs: number = turnLimits.pauseMs) {
    this.#pauseMs = pauseMs;
  }

  hear(strength: number, passedMs: number): TurnState {
    const { patienceMs, shortestMs, longestMs, remembered } = turnLimits;
    this.#recent.push(strength);
    if (this.#recent.length > remembered) {
      this.#recent.shift();
    }
    const loud = strength > Math.max(0.008, Math.min(...this.#recent) * 2.2);
    if (loud) {
      this.#voiced += passedMs;
      this.#silent = 0;
    } else {
      this.#silent += passedMs;
    }
    if (this.#voiced < shortestMs) {
      if (this.#silent >= 400) {
        this.#voiced = 0;
      }
      this.#waited += passedMs;
      return this.#waited >= patienceMs ? "quiet" : "waiting";
    }
    this.#length += passedMs;
    return this.#silent >= this.#pauseMs || this.#length >= longestMs ? "said" : "speaking";
  }
}
