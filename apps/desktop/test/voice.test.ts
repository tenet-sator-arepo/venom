import { describe, expect, it, vi } from "vitest";
import { Call, spokenPart, type CallOptions, type Line } from "../src/renderer/src/voice/call.ts";
import { pitchOf, pitchRange, stretched } from "../src/renderer/src/voice/pitch.ts";
import { firstThatWorks, MutedError, troubleOf, troubleWords } from "../src/renderer/src/voice/trouble.ts";
import { Turn, turnLimits, type TurnState } from "../src/renderer/src/voice/turn.ts";

const line = (key: string, words = "Your mail is open.", tap = false): Line => ({ key, words, tap });

function talking(change: Partial<CallOptions> = {}) {
  const phases: string[] = [];
  const later: (() => void)[] = [];
  const listens: { readonly signal: AbortSignal; readonly done: (audio: string | null) => void }[] = [];
  const options = {
    allowed: () => true,
    allow: vi.fn(),
    listen: vi.fn((signal: AbortSignal) => new Promise<string | null>((done) => listens.push({ signal, done }))),
    hear: vi.fn(async () => ({ ok: true, text: "open my mail" }) as const),
    send: vi.fn(async () => ({ ok: true })),
    speak: vi.fn(async () => "sound"),
    play: vi.fn(async () => undefined),
    working: () => false,
    changed: (state: { readonly phase: string }) => void phases.push(state.phase),
    later: (run: () => void) => void later.push(run),
    ...change,
  } satisfies CallOptions;
  return { call: new Call(options), options, phases, later, listens };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a spoken conversation", () => {
  it("hears her, waits for the answer, says it out loud and listens again", async () => {
    const { call, options, phases, listens } = talking();
    call.press(line("old"));
    listens[0]?.done("wav");
    await settled();
    expect(options.hear).toHaveBeenCalledWith("wav");
    expect(options.send).toHaveBeenCalledWith("open my mail");
    call.saw(line("old"));
    expect(options.speak).not.toHaveBeenCalled();
    call.saw(line("new"));
    await settled();
    expect(options.speak).toHaveBeenCalledExactlyOnceWith("Your mail is open.");
    expect(phases).toEqual(["listening", "hearing", "waiting", "speaking", "listening"]);
  });

  it("ends when she stays quiet, unless a job is still running", async () => {
    const idle = talking();
    idle.call.press(null);
    idle.listens[0]?.done(null);
    await settled();
    expect(idle.call.state.phase).toBe("away");

    const busy = talking({ working: () => true });
    busy.call.press(null);
    busy.listens[0]?.done(null);
    await settled();
    expect(busy.call.state.phase).toBe("waiting");
  });

  it("stops talking and listens when she calls it in the middle", async () => {
    let heard: AbortSignal | null = null;
    const { call, options, listens } = talking({
      play: (_audio, signal) => {
        heard = signal;
        return new Promise(() => undefined);
      },
    });
    call.wait(null);
    call.saw(line("new"));
    await settled();
    call.press(line("new"));
    expect(heard).toMatchObject({ aborted: true });
    expect(call.state.phase).toBe("listening");
    expect(listens).toHaveLength(1);
    expect(options.listen).toHaveBeenCalledOnce();
  });

  it("closes the microphone when she calls it again while it listens", () => {
    const { call, listens } = talking();
    call.press(null);
    call.press(null);
    expect(listens[0]?.signal.aborted).toBe(true);
    expect(call.state.phase).toBe("away");
  });

  it("comes when she says its name, and does not hang up when it is already listening", async () => {
    const { call, listens } = talking();
    call.wake(null);
    call.wake(null);
    expect(call.state.phase).toBe("listening");
    expect(listens).toHaveLength(1);
    expect(listens[0]?.signal.aborted).toBe(false);
  });

  it("never opens the microphone for a yes that has to be tapped", async () => {
    const { call, options } = talking();
    call.wait(null);
    call.saw(line("pay", "Pay 5,000 francs?", true));
    await settled();
    expect(options.speak).toHaveBeenCalledOnce();
    expect(options.listen).not.toHaveBeenCalled();
    call.saw(line("pay", "Pay 5,000 francs?", true));
    expect(options.speak).toHaveBeenCalledOnce();
    expect(call.state.phase).toBe("waiting");
  });

  it("says plainly what is wrong with the microphone, then leaves", async () => {
    const { call, later } = talking({ listen: () => Promise.reject(new DOMException("Could not start audio source", "NotReadableError")) });
    call.press(null);
    await settled();
    expect(call.state).toMatchObject({ phase: "away", note: troubleWords.computer.busy });
    later[0]?.();
    expect(call.state.note).toBeNull();
  });

  it("asks before it uses the microphone the first time, and listens once she allows it", () => {
    let allowed = false;
    const { call, options } = talking({ allowed: () => allowed, allow: () => void (allowed = true) });
    call.press(null);
    expect(call.state.phase).toBe("asking");
    expect(options.listen).not.toHaveBeenCalled();
    call.allow();
    expect(allowed).toBe(true);
    expect(call.state.phase).toBe("listening");
    expect(options.listen).toHaveBeenCalledOnce();
  });

  it("keeps the conversation when the voice is lost", async () => {
    const { call, options } = talking({ speak: async () => null });
    call.wait(null);
    call.saw(line("new"));
    await settled();
    expect(options.play).not.toHaveBeenCalled();
    expect(call.state.phase).toBe("listening");
  });

  it("starts speaking after the first sentence, while the answer is still being written", async () => {
    const played: (() => void)[] = [];
    const { call, options } = talking({ speak: vi.fn(async (words: string) => words), play: vi.fn(() => new Promise<void>((done) => void played.push(done))) });
    const growing = (words: string, more: boolean): Line => ({ key: "new", words, tap: false, more });
    call.wait(null);
    call.saw(growing("Your mail has three new", true));
    call.saw(growing("Your mail has three new letters. The first", true));
    await settled();
    expect(options.speak).toHaveBeenLastCalledWith("Your mail has three new letters.");
    expect(options.play).toHaveBeenCalledTimes(1);
    call.saw(growing("Your mail has three new letters. The first one is from your bank. The second is an invoice.", false));
    await settled();
    expect(options.speak).toHaveBeenLastCalledWith("The first one is from your bank. The second is an invoice.");
    expect(options.play).toHaveBeenCalledTimes(1);
    played[0]?.();
    await settled();
    expect(options.play).toHaveBeenCalledTimes(2);
    expect(call.state.phase).toBe("speaking");
    played[1]?.();
    await settled();
    expect(options.speak).toHaveBeenCalledTimes(2);
    expect(call.state.phase).toBe("listening");
  });

  it("finishes speaking when the answer breaks off, and stops at once when she leaves", async () => {
    const broken = talking();
    broken.call.wait(null);
    broken.call.saw({ key: "new", words: "Your mail has three new letters. The", tap: false, more: true });
    await settled();
    expect(broken.call.state.phase).toBe("speaking");
    broken.call.saw(null);
    await settled();
    expect(broken.call.state.phase).toBe("listening");
    expect(broken.options.speak).toHaveBeenCalledTimes(2);

    const left = talking();
    left.call.wait(null);
    left.call.saw({ key: "new", words: "Your mail has three new letters. The", tap: false, more: true });
    await settled();
    left.call.end();
    await settled();
    expect(left.call.state.phase).toBe("away");
    expect(left.options.speak).toHaveBeenCalledTimes(1);
  });

  it("cuts a long answer at the end of a sentence", () => {
    const long = `${"This is one sentence. ".repeat(60)}`;
    expect(spokenPart(long).length).toBeLessThanOrEqual(900);
    expect(spokenPart(long).endsWith("sentence.")).toBe(true);
    expect(spokenPart("Short one.")).toBe("Short one.");
  });
});

describe("knowing when she has finished", () => {
  const everyMs = 50;
  const run = (turn: Turn, strength: number, ms: number): TurnState => {
    let state: TurnState = "waiting";
    for (let passed = 0; passed < ms && state !== "said" && state !== "quiet"; passed += everyMs) {
      state = turn.hear(strength, everyMs);
    }
    return state;
  };

  it("waits through a short pause and ends after a real one", () => {
    const turn = new Turn();
    expect(run(turn, 0.004, 1000)).toBe("waiting");
    expect(run(turn, 0.12, 900)).toBe("speaking");
    expect(run(turn, 0.004, 700)).toBe("speaking");
    expect(run(turn, 0.12, 900)).toBe("speaking");
    expect(run(turn, 0.004, 1200)).toBe("said");
  });

  it("gives up when nobody speaks, and a click is not speech", () => {
    const turn = new Turn();
    run(turn, 0.004, 1000);
    expect(run(turn, 0.3, 100)).toBe("waiting");
    expect(run(turn, 0.004, 9000)).toBe("quiet");
  });

  it("hears her over a fan, and the fan alone never keeps it recording", () => {
    const turn = new Turn();
    expect(run(turn, 0.05, 2000)).toBe("waiting");
    expect(run(turn, 0.2, 900)).toBe("speaking");
    expect(run(turn, 0.05, 1200)).toBe("said");
    expect(run(new Turn(), 0.05, 9000)).toBe("quiet");
  });

  it("never records forever", () => {
    const turn = new Turn();
    let state: TurnState = "waiting";
    for (let passed = 0; passed < turnLimits.longestMs * 2 && state !== "said"; passed += 400) {
      run(turn, 0.2, 300);
      state = run(turn, 0.01, 100);
    }
    expect(state).toBe("said");
  });
});

describe("a microphone that does not start", () => {
  const busy = new DOMException("Could not start audio source", "NotReadableError");

  it("tries the next way, and stops at once when Windows says no", async () => {
    const failed = vi.fn();
    expect(await firstThatWorks(["helped", "raw"], async (way) => (way === "helped" ? Promise.reject(busy) : way), failed)).toBe("raw");
    expect(failed).toHaveBeenCalledExactlyOnceWith("helped", busy);
    const tried = vi.fn(() => Promise.reject(new DOMException("Permission denied", "NotAllowedError")));
    await expect(firstThatWorks(["helped", "raw"], tried, () => undefined)).rejects.toThrow("Permission denied");
    expect(tried).toHaveBeenCalledOnce();
  });

  it("names what is wrong", () => {
    expect(troubleOf(busy)).toBe("busy");
    expect(troubleOf(new DOMException("none", "NotFoundError"))).toBe("missing");
    expect(troubleOf(new MutedError("silence"))).toBe("muted");
    expect(troubleOf("odd")).toBe("other");
  });
});

describe("from bass to thin", () => {
  it("keeps the saved depth inside what sounds human", () => {
    expect(pitchOf(null)).toBe(pitchRange.usual);
    expect(pitchOf("loud")).toBe(pitchRange.usual);
    expect(pitchOf("9")).toBe(pitchRange.highest);
    expect(pitchOf("0.7")).toBe(0.7);
  });

  it("changes the length without changing the tone", () => {
    const rate = 24_000;
    const tone = Float32Array.from({ length: rate }, (_, index) => Math.sin((2 * Math.PI * 200 * index) / rate));
    const longer = stretched(tone, rate, 1.5);
    expect(longer.length / tone.length).toBeCloseTo(1.5, 1);
    let crossings = 0;
    for (let index = 4801; index < 4801 + rate; index += 1) {
      crossings += (longer[index - 1] ?? 0) < 0 && (longer[index] ?? 0) >= 0 ? 1 : 0;
    }
    expect(Math.abs(crossings - 200)).toBeLessThanOrEqual(6);
  });
});
