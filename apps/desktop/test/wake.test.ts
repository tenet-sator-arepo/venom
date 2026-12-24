import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alike, Ear, earLimits, learn, type Embed, type Example } from "../src/main/wake/ear.ts";
import { modelBytes } from "../src/main/wake/model.ts";
import { picture, rowOf } from "../src/main/wake/picture.ts";
import { Wake, wakeWords } from "../src/main/wake/wake.ts";
import type { WakeView } from "../src/shared/bridge.ts";

const embed: Embed = async (rows) => {
  const answer = new Float32Array(96);
  for (let part = 0; part < 3; part += 1) {
    for (let band = 0; band < picture.bands; band += 1) {
      let sum = 0;
      for (let row = part * 25; row < part * 25 + 25; row += 1) {
        sum += rows[row * picture.bands + band] ?? 0;
      }
      answer[part * picture.bands + band] = Math.max(0, sum / 25 - 4) ** 2;
    }
  }
  return answer;
};

const hiss = (ms: number) => Float32Array.from({ length: ms * 16 }, () => (Math.random() - 0.5) * 0.001);

function said(tones: readonly number[], ms = 160, loud = 0.3): Float32Array {
  return Float32Array.from({ length: tones.length * ms * 16 }, (_, index) => loud * Math.sin((2 * Math.PI * (tones[Math.floor(index / (ms * 16))] ?? 0) * index) / picture.rate));
}

function together(...parts: readonly Float32Array[]): Float32Array {
  return Float32Array.from(parts.flatMap((part) => [...part]));
}

const name = [300, 900, 1900, 600];
const other = [2600, 400, 3100, 1300];

async function taught(tones: readonly number[] = name): Promise<Example[]> {
  const examples = await Promise.all([150, 160, 170, 165].map((ms) => learn(together(hiss(300), said(tones, ms), hiss(300)), embed)));
  return examples.filter((example) => example !== null);
}

async function listening(examples: readonly Example[], sound: Float32Array): Promise<number> {
  const heard = vi.fn();
  const ear = new Ear({ examples, embed, heard });
  for (let at = 0; at < sound.length; at += 640) {
    await ear.hear(sound.slice(at, at + 640));
  }
  return heard.mock.calls.length;
}

describe("hearing her name on this computer only", () => {
  it("sees a tone in the right band and silence as nothing", () => {
    const row = rowOf(Float32Array.from({ length: picture.window }, (_, index) => 0.3 * Math.sin((2 * Math.PI * 1000 * index) / picture.rate)));
    expect(row).toHaveLength(32);
    expect(row.indexOf(Math.max(...row))).toBe(13);
    expect(Math.max(...row)).toBeCloseTo(12.2736, 3);
    expect([...rowOf(new Float32Array(picture.window))].every((value) => value === 2)).toBe(true);
  });

  it("learns a name from four examples and knows it again, quieter and faster", async () => {
    const examples = await taught();
    expect(examples).toHaveLength(earLimits.examples);
    expect(alike(examples)).toBe(true);
    expect(await listening(examples, together(hiss(1200), said(name, 155, 0.1), hiss(800)))).toBe(1);
  });

  it("stays quiet for other words, for silence, and for the name buried in a long talk", async () => {
    const examples = await taught();
    expect(await listening(examples, together(hiss(1200), said(other), hiss(800)))).toBe(0);
    expect(await listening(examples, hiss(4000))).toBe(0);
    expect(await listening(examples, together(hiss(1200), said([...other, ...other, ...other, ...name]), hiss(800)))).toBe(0);
  });

  it("does not learn from a click, a speech or four different words", async () => {
    expect(await learn(together(hiss(300), said([500], 60), hiss(300)), embed)).toBeNull();
    expect(await learn(together(hiss(300), said([...name, ...other, ...name, ...other]), hiss(300)), embed)).toBeNull();
    const mixed = await Promise.all([name, other, [3400, 3400, 200, 200], [700, 3600, 700, 3600]].map((tones) => learn(together(hiss(300), said(tones), hiss(300)), embed)));
    expect(alike(mixed.filter((example) => example !== null))).toBe(false);
  });
});

describe("keeping her name", () => {
  let folder: string;
  let file: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "venom-wake-"));
    file = join(folder, "wake.json");
  });
  afterEach(() => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

  const sounds = () => [150, 160, 170, 165].map((ms) => together(hiss(300), said(name, ms), hiss(300)));

  function made(load: () => Promise<Embed> = async () => embed) {
    const views: WakeView[] = [];
    const heard = vi.fn();
    return { wake: new Wake({ file, load, heard, changed: (view) => void views.push(view), warn: () => undefined }), views, heard };
  }

  it("listens only after she teaches it, keeps no sound, and remembers after a restart", async () => {
    const { wake } = made();
    await wake.start();
    expect(wake.view).toEqual({ name: null, on: false, hearing: false });
    expect(await wake.learn(" Hey VENOM ", sounds())).toEqual({ ok: true });
    expect(wake.view).toEqual({ name: "Hey VENOM", on: true, hearing: true });
    expect(Object.keys(JSON.parse(await readFile(file, "utf8")) as object)).toEqual(["name", "on", "examples"]);
    expect((await readFile(file)).length).toBeLessThan(120_000);

    const again = made();
    await again.wake.start();
    expect(again.wake.view).toEqual({ name: "Hey VENOM", on: true, hearing: true });
  });

  it("closes the microphone when she turns it off or the computer is locked", async () => {
    const { wake, views } = made();
    await wake.learn("Hey VENOM", sounds());
    wake.leave(true);
    expect(views.at(-1)).toMatchObject({ on: true, hearing: false });
    wake.leave(false);
    expect(views.at(-1)).toMatchObject({ hearing: true });
    expect(await wake.turn(false)).toEqual({ name: "Hey VENOM", on: false, hearing: false });
  });

  it("says plainly why it could not learn, and leaves the old name alone", async () => {
    const { wake } = made();
    await wake.learn("Hey VENOM", sounds());
    expect(await wake.learn("Shadow", [hiss(500), hiss(500), hiss(500), hiss(500)])).toEqual({ ok: false, reason: wakeWords.length });
    expect(await wake.learn("Shadow", "not a sound")).toEqual({ ok: false, reason: wakeWords.length });
    expect(wake.view.name).toBe("Hey VENOM");
    expect(await wake.ready()).toEqual({ ok: true });
    const offline = made(() => Promise.reject(new Error("offline"))).wake;
    expect(await offline.ready()).toEqual({ ok: false, reason: wakeWords.model });
    expect(await offline.learn("Shadow", sounds())).toEqual({ ok: false, reason: wakeWords.model });
  });

  it("starts calmly from a broken file, and refuses a model that is not the one I tested", async () => {
    await writeFile(file, "{");
    const { wake } = made();
    await wake.start();
    expect(wake.view.hearing).toBe(false);
    await expect(modelBytes(join(folder, "model.onnx"), async () => new Response("something else"))).rejects.toThrow("did not arrive whole");
  });
});
