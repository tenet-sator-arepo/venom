import { randomUUID } from "node:crypto";
import type { SealedAsk } from "../shared/bridge.ts";

export type SealRequest = Omit<SealedAsk, "id" | "until" | "seconds">;

export interface SealerOptions {
  readonly seconds: number;
  readonly now?: () => number;
}

interface Waiting {
  readonly ask: SealedAsk;
  readonly settle: (secret: string | null) => void;
}

export class Sealer {
  readonly #options: SealerOptions;
  readonly #listeners = new Set<(ask: SealedAsk | null) => void>();
  #waiting: Waiting | null = null;

  constructor(options: SealerOptions) {
    this.#options = options;
  }

  get view(): SealedAsk | null {
    return this.#waiting?.ask ?? null;
  }

  onChange(listener: (ask: SealedAsk | null) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  ask(request: SealRequest, signal: AbortSignal): Promise<string | null> {
    this.#close(null);
    if (signal.aborted) {
      return Promise.resolve(null);
    }
    const seconds = this.#options.seconds;
    const ask: SealedAsk = { ...request, id: randomUUID(), until: (this.#options.now ?? Date.now)() + seconds * 1000, seconds };
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.#close(null), seconds * 1000);
      const stop = () => this.#close(null);
      signal.addEventListener("abort", stop, { once: true });
      this.#waiting = {
        ask,
        settle: (secret) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", stop);
          resolve(secret);
        },
      };
      this.#tell();
    });
  }

  answer(id: string, secret: string | null): boolean {
    if (this.#waiting?.ask.id !== id) {
      return false;
    }
    this.#close(secret !== null && secret.length > 0 ? secret : null);
    return true;
  }

  close(): void {
    this.#close(null);
  }

  #close(secret: string | null): void {
    const waiting = this.#waiting;
    if (waiting === null) {
      return;
    }
    this.#waiting = null;
    waiting.settle(secret);
    this.#tell();
  }

  #tell(): void {
    const view = this.view;
    for (const listener of this.#listeners) {
      listener(view);
    }
  }
}
