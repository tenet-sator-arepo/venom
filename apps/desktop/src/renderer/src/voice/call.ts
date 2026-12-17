import { troubleOf, troubleWords, type MicrophoneTrouble } from "./trouble.ts";

export type CallPhase = "away" | "asking" | "listening" | "hearing" | "waiting" | "speaking";

export interface CallState {
  readonly phase: CallPhase;
  readonly heard: string | null;
  readonly note: string | null;
}

export interface Line {
  readonly key: string;
  readonly words: string;
  readonly tap: boolean;
  readonly more?: boolean;
}

export interface CallOptions {
  readonly allowed: () => boolean;
  readonly allow: () => void;
  readonly trouble?: Readonly<Record<MicrophoneTrouble, string>>;
  readonly listen: (signal: AbortSignal) => Promise<string | null>;
  readonly hear: (audio: string) => Promise<{ readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: string }>;
  readonly send: (text: string) => Promise<{ readonly ok: boolean; readonly reason?: string }>;
  readonly speak: (words: string) => Promise<string | null>;
  readonly play: (audio: string, signal: AbortSignal) => Promise<void>;
  readonly working: () => boolean;
  readonly changed: (state: CallState) => void;
  readonly later?: (run: () => void, ms: number) => void;
}

export const callWords = {
  again: "I didn't catch that, buddy.",
} as const;

const noteMs = 8000;
const longestSpoken = 900;

export function spokenPart(words: string): string {
  if (words.length <= longestSpoken) {
    return words;
  }
  const cut = words.slice(0, longestSpoken);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > 0 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" "));
}

const shortest = 20;

export function pieceEnd(words: string, from: number, more: boolean): number {
  const ends = [...words.matchAll(/[.!?](?=\s)|\n/gu)].map((found) => found.index + 1).filter((end) => end - from >= shortest);
  const end = (from === 0 ? ends[0] : ends.at(-1)) ?? from;
  if (more) {
    return end;
  }
  return from === 0 && end > 0 && words.length - end >= shortest ? end : words.length;
}

interface Piece {
  readonly audio: string | null;
  readonly end: number;
}

export class Call {
  readonly #options: CallOptions;
  #state: CallState = { phase: "away", heard: null, note: null };
  #turn = new AbortController();
  #said: string | null = null;
  #line: Line | null = null;
  #grown: () => void = () => undefined;

  constructor(options: CallOptions) {
    this.#options = options;
  }

  get state(): CallState {
    return this.#state;
  }

  press(line: Line | null): void {
    if (this.#state.phase === "listening") {
      this.end();
      return;
    }
    this.#said = line?.key ?? this.#said;
    if (!this.#options.allowed()) {
      this.#fresh();
      this.#change({ phase: "asking", heard: null, note: null });
      return;
    }
    void this.#listen();
  }

  allow(): void {
    this.#options.allow();
    void this.#listen();
  }

  wake(line: Line | null): void {
    if (this.#state.phase !== "listening" && this.#state.phase !== "hearing") {
      this.press(line);
    }
  }

  wait(line: Line | null): void {
    this.#said = line?.key ?? this.#said;
    this.#fresh();
    this.#change({ phase: "waiting", heard: null, note: null });
  }

  end(): void {
    this.#turn.abort();
    this.#change({ phase: "away", heard: null, note: null });
  }

  saw(line: Line | null): void {
    if (this.#state.phase === "speaking" && this.#line !== null) {
      this.#line = line?.key === this.#line.key ? line : { ...this.#line, more: false };
      this.#grown();
      return;
    }
    if (this.#state.phase === "waiting" && line !== null && line.key !== this.#said) {
      void this.#answer(line);
    }
  }

  async #listen(): Promise<void> {
    const turn = this.#fresh();
    this.#change({ phase: "listening", heard: null, note: null });
    const audio = await this.#options.listen(turn).catch((error: unknown) => ({ trouble: troubleOf(error) }));
    if (turn.aborted) {
      return;
    }
    if (audio !== null && typeof audio === "object") {
      this.#leave((this.#options.trouble ?? troubleWords.computer)[audio.trouble]);
      return;
    }
    if (audio === null) {
      this.#rest();
      return;
    }
    this.#change({ phase: "hearing", heard: null, note: null });
    const heard = await this.#options.hear(audio);
    if (turn.aborted) {
      return;
    }
    if (!heard.ok || heard.text.trim() === "") {
      this.#leave(heard.ok ? callWords.again : heard.reason);
      return;
    }
    this.#change({ phase: "waiting", heard: heard.text, note: null });
    const sent = await this.#options.send(heard.text);
    if (!sent.ok && !turn.aborted) {
      this.#leave(sent.reason ?? callWords.again);
    }
  }

  async #answer(line: Line): Promise<void> {
    const turn = this.#fresh();
    this.#said = line.key;
    this.#change({ phase: "speaking", heard: null, note: null });
    this.#line = line;
    let coming = this.#piece(0, turn);
    for (let piece = await coming; piece !== null && !turn.aborted; piece = await coming) {
      coming = this.#piece(piece.end, turn);
      if (piece.audio !== null) {
        await this.#options.play(piece.audio, turn).catch(() => undefined);
      }
    }
    if (turn.aborted) {
      return;
    }
    if (line.tap) {
      this.wait(line);
    } else {
      void this.#listen();
    }
  }

  async #piece(from: number, turn: AbortSignal): Promise<Piece | null> {
    while (!turn.aborted && this.#line !== null) {
      const words = spokenPart(this.#line.words);
      const more = this.#line.more === true && words === this.#line.words;
      const end = pieceEnd(words, from, more);
      if (end > from && words.slice(from, end).trim() !== "") {
        return { audio: await this.#options.speak(words.slice(from, end).trim()).catch(() => null), end };
      }
      if (!more) {
        return null;
      }
      await new Promise<void>((resolve) => {
        this.#grown = resolve;
        turn.addEventListener("abort", () => resolve(), { once: true });
      });
    }
    return null;
  }

  #rest(): void {
    if (this.#options.working()) {
      this.wait(null);
    } else {
      this.end();
    }
  }

  #leave(note: string): void {
    const turn = this.#turn.signal;
    this.#change({ phase: "away", heard: null, note });
    (this.#options.later ?? ((run, ms) => void setTimeout(run, ms)))(() => {
      if (!turn.aborted && this.#state.note === note) {
        this.#rest();
      }
    }, noteMs);
  }

  #fresh(): AbortSignal {
    this.#turn.abort();
    this.#turn = new AbortController();
    return this.#turn.signal;
  }

  #change(state: CallState): void {
    this.#state = state;
    this.#options.changed(state);
  }
}
