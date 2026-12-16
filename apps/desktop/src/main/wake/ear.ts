import { picture, rowOf, strengthOf } from "./picture.ts";

export type Embed = (rows: Float32Array) => Promise<Float32Array>;

export interface Example {
  readonly steps: readonly (readonly number[])[];
  readonly frames: number;
}

export const earLimits = { examples: 4, compared: 3, shortest: 35, longest: 220, near: 0.19, farthest: 0.215, alike: 0.26 } as const;

const firstWindow = 28;
const tail = 16;
const quietFrames = 25;
const remembered = 150;
const restFrames = 150;
const waitingMost = 40;

function unit(vector: ArrayLike<number>): number[] {
  const values = Array.from(vector);
  const length = Math.hypot(...values) || 1;
  return values.map((value) => value / length);
}

function apart(one: readonly number[], other: readonly number[]): number {
  return 1 - one.reduce((sum, value, index) => sum + value * (other[index] ?? 0), 0);
}

export function distance(example: Example, steps: readonly (readonly number[])[]): number {
  let row: number[] = [];
  example.steps.forEach((wanted, index) => {
    const next: number[] = [];
    steps.forEach((step, at) => {
      const before = index === 0 ? 0 : Math.min(row[at] ?? Infinity, at > 0 ? (row[at - 1] ?? Infinity) : Infinity, at > 0 ? (next[at - 1] ?? Infinity) : Infinity);
      next.push(apart(wanted, step) + before);
    });
    row = next;
  });
  return (row.at(-1) ?? Infinity) / Math.max(1, example.steps.length);
}

export function closeness(examples: readonly Example[], steps: readonly (readonly number[])[]): number {
  const nearest = examples.map((example) => distance(example, steps)).sort((one, other) => one - other).slice(0, earLimits.compared);
  return nearest.length === 0 ? Infinity : nearest.reduce((sum, value) => sum + value, 0) / nearest.length;
}

function stacked(rows: readonly Float32Array[]): Float32Array {
  const whole = new Float32Array(rows.length * picture.bands);
  rows.forEach((row, index) => whole.set(row, index * picture.bands));
  return whole;
}

export async function learn(samples: Float32Array, embed: Embed): Promise<Example | null> {
  const { hop, window, tall, stride } = picture;
  const levels = Array.from({ length: Math.floor(samples.length / hop) }, (_, index) => strengthOf(samples.subarray(index * hop, (index + 1) * hop)));
  const loud = Math.max(0.006, Math.max(...levels, 0) * 0.06);
  const first = levels.findIndex((level) => level > loud);
  const last = levels.findLastIndex((level) => level > loud);
  const frames = last - first;
  if (first < 0 || frames < earLimits.shortest || frames > earLimits.longest) {
    return null;
  }
  const hush = Math.min(...levels, 0.002);
  const lead = tall * hop;
  const padded = Float32Array.from({ length: lead * 2 + (frames + 1) * hop }, () => (Math.random() - 0.5) * hush * 3.4);
  padded.set(samples.subarray(first * hop, (last + 1) * hop), lead);
  const rows = Array.from({ length: Math.floor((padded.length - window) / hop) + 1 }, (_, index) => rowOf(padded.subarray(index * hop, index * hop + window)));
  const steps: number[][] = [];
  for (let end = tall + firstWindow; end <= Math.min(rows.length, tall + Math.max(frames, firstWindow + tail) + tail); end += stride) {
    steps.push(unit(await embed(stacked(rows.slice(end - tall, end)))));
  }
  return { steps, frames };
}

export function alike(examples: readonly Example[]): boolean {
  return examples.every((example) => {
    const others = examples.filter((other) => other !== example);
    return Math.min(...others.map((other) => distance(other, example.steps))) <= earLimits.alike;
  });
}

export class Ear {
  readonly #examples: readonly Example[];
  readonly #embed: Embed;
  readonly #heard: () => void;
  readonly #longest: number;
  readonly #near: number;
  #left = new Float32Array(0);
  #rows: Float32Array[] = [];
  #levels: number[] = [];
  #steps: number[][] = [];
  #count = 0;
  #quiet = quietFrames;
  #spoken = Infinity;
  #rest = 0;
  #waiting = 0;
  #work: Promise<void> = Promise.resolve();

  constructor({ examples, embed, heard }: { readonly examples: readonly Example[]; readonly embed: Embed; readonly heard: () => void }) {
    this.#examples = examples;
    this.#embed = embed;
    this.#heard = heard;
    this.#longest = Math.max(0, ...examples.map(({ frames }) => frames)) * 1.35 + firstWindow + tail;
    this.#near = Math.min(earLimits.farthest, earLimits.near + Math.max(0, Math.max(0, ...examples.map(({ steps }) => steps.length)) - 6) * 0.006);
  }

  hear(block: Float32Array): Promise<void> {
    if (this.#waiting < waitingMost) {
      this.#waiting += 1;
      this.#work = this.#work.then(() => this.#take(block)).finally(() => {
        this.#waiting -= 1;
      });
    }
    return this.#work;
  }

  async #take(block: Float32Array): Promise<void> {
    const samples = new Float32Array(this.#left.length + block.length);
    samples.set(this.#left);
    samples.set(block, this.#left.length);
    let at = 0;
    for (; at + picture.window <= samples.length; at += picture.hop) {
      await this.#frame(samples.subarray(at, at + picture.window));
    }
    this.#left = samples.slice(at);
  }

  async #frame(samples: Float32Array): Promise<void> {
    this.#count += 1;
    this.#rows.push(rowOf(samples));
    this.#levels.push(strengthOf(samples.subarray(0, picture.hop)));
    this.#rows.splice(0, this.#rows.length - picture.tall);
    this.#levels.splice(0, this.#levels.length - remembered);
    this.#rest = Math.max(0, this.#rest - 1);
    if ((this.#levels.at(-1) ?? 0) > Math.max(0.008, Math.min(...this.#levels) * 3)) {
      if (this.#quiet >= quietFrames) {
        this.#spoken = 0;
        this.#steps = [];
      }
      this.#quiet = 0;
    } else {
      this.#quiet += 1;
    }
    this.#spoken += 1;
    if (this.#count % picture.stride !== 0 || this.#rest > 0 || this.#rows.length < picture.tall || this.#spoken < firstWindow || this.#spoken > this.#longest) {
      return;
    }
    this.#steps.push(unit(await this.#embed(stacked(this.#rows))));
    if (closeness(this.#examples, this.#steps) < this.#near) {
      this.#rest = restFrames;
      this.#spoken = Infinity;
      this.#steps = [];
      this.#heard();
    }
  }
}
