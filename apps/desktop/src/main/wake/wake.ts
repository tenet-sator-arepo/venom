import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import type { WakeLearnt, WakeView } from "../../shared/bridge.ts";
import { alike, Ear, earLimits, learn, type Embed, type Example } from "./ear.ts";

const Saved = z.strictObject({
  name: z.string().min(1).max(40),
  on: z.boolean(),
  examples: z.array(z.strictObject({ steps: z.array(z.array(z.number()).length(96)).min(1), frames: z.number().positive() })).length(earLimits.examples),
});

const Sounds = z.array(z.instanceof(Float32Array)).length(earLimits.examples);

export const wakeWords = {
  length: "That was too short or too long, buddy. Two words work best, like Hey VENOM.",
  apart: "Those sounded too different from each other, buddy. Say it the same way each time.",
  model: "I couldn't get my listening model, buddy. Check the internet and try again.",
} as const;

export interface WakeOptions {
  readonly file: string;
  readonly load: () => Promise<Embed>;
  readonly heard: () => void;
  readonly changed: (view: WakeView) => void;
  readonly warn: (words: string) => void;
}

export class Wake {
  readonly #options: WakeOptions;
  #saved: z.infer<typeof Saved> | null = null;
  #embed: Promise<Embed> | null = null;
  #ear: Ear | null = null;
  #away = false;

  constructor(options: WakeOptions) {
    this.#options = options;
  }

  get view(): WakeView {
    const on = this.#saved?.on ?? false;
    return { name: this.#saved?.name ?? null, on, hearing: on && this.#ear !== null && !this.#away };
  }

  async start(): Promise<void> {
    const kept = await readFile(this.#options.file, "utf8").catch(() => null);
    if (kept === null) {
      return;
    }
    try {
      this.#saved = Saved.parse(JSON.parse(kept));
      await this.#listen();
    } catch (error) {
      this.#options.warn(`the name listener could not start: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.#options.changed(this.view);
  }

  async turn(on: boolean): Promise<WakeView> {
    if (this.#saved !== null) {
      await this.#keep({ ...this.#saved, on });
    }
    return this.view;
  }

  async ready(): Promise<WakeLearnt> {
    const embed = await this.#model().catch(() => null);
    return embed === null ? { ok: false, reason: wakeWords.model } : { ok: true };
  }

  async learn(name: string, given: unknown): Promise<WakeLearnt> {
    const sounds = Sounds.safeParse(given);
    const clean = name.trim().slice(0, 40);
    if (!sounds.success || clean === "") {
      return { ok: false, reason: wakeWords.length };
    }
    const embed = await this.#model().catch(() => null);
    if (embed === null) {
      return { ok: false, reason: wakeWords.model };
    }
    const examples: Example[] = [];
    for (const sound of sounds.data) {
      const example = await learn(sound, embed);
      if (example === null) {
        return { ok: false, reason: wakeWords.length };
      }
      examples.push(example);
    }
    if (!alike(examples)) {
      return { ok: false, reason: wakeWords.apart };
    }
    await this.#keep({ name: clean, on: true, examples: examples.map(({ steps, frames }) => ({ steps: steps.map((step) => [...step]), frames })) });
    return { ok: true };
  }

  leave(away: boolean): void {
    if (this.#away !== away) {
      this.#away = away;
      this.#options.changed(this.view);
    }
  }

  hear(block: unknown): void {
    if (this.view.hearing && block instanceof Float32Array) {
      void this.#ear?.hear(block).catch((error: unknown) => this.#options.warn(`the name listener stumbled: ${String(error)}`));
    }
  }

  async #keep(saved: z.infer<typeof Saved>): Promise<void> {
    this.#saved = saved;
    await writeFile(this.#options.file, JSON.stringify(saved));
    await this.#listen().catch((error: unknown) => this.#options.warn(`the name listener could not start: ${String(error)}`));
    this.#options.changed(this.view);
  }

  async #listen(): Promise<void> {
    this.#ear = null;
    if (this.#saved?.on === true) {
      this.#ear = new Ear({ examples: this.#saved.examples, embed: await this.#model(), heard: this.#options.heard });
    }
  }

  #model(): Promise<Embed> {
    this.#embed ??= this.#options.load().catch((error: unknown) => {
      this.#embed = null;
      throw error;
    });
    return this.#embed;
  }
}
