import { describe, expect, it, vi } from "vitest";
import { Call, callWords, spokenPart, type CallOptions, type Line } from "../src/renderer/src/voice/call.ts";
import { pitchOf, pitchRange, stretched } from "../src/renderer/src/voice/pitch.ts";
import { Turn, turnLimits, type TurnState } from "../src/renderer/src/voice/turn.ts";

const line = (key: string, words = "Your mail is open.", tap = false): Line => ({ key, words, tap });

function talking(change: Partial<CallOptions> = {}) {
  const phases: string[] = [];
  const later: (() => void)[] = [];
  const listens: { readonly signal: AbortSignal; readonly done: (audio: string | null) => void }[] = [];
  const options = {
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

  it("says plainly when there is no microphone, then leaves", async () => {
    const { call, later } = talking({ listen: () => Promise.reject(new Error("no microphone")) });
    call.press(null);
    await settled();
    expect(call.state).toMatchObject({ phase: "away", note: callWords.deaf });
    later[0]?.();
    expect(call.state.note).toBeNull();
  });

  it("keeps the conversation when the voice is lost", async () => {
    const { call, options } = talking({ speak: async () => null });
    call.wait(null);
    call.saw(line("new"));
    await settled();
    expect(options.play).not.toHaveBeenCalled();
    expect(call.state.phase).toBe("listening");
  });

  it("cuts a long answer at the end of a sentence", () => {
    const long = `${"This is one sentence. ".repeat(60)}`;
    expect(spokenPart(long).length).toBeLessThanOrEqual(900);
    expect(spokenPart(long).endsWith("sentence.")).toBe(true);
    expect(spokenPart("Short one.")).toBe("Short one.");
  });
});

describe("knowing when she has finished", () => {
  const run = (turn: Turn, strength: number, ms: number): TurnState => {
    let state: TurnState = "waiting";
    for (let passed = 0; passed < ms && state !== "said" && state !== "quiet"; passed += turnLimits.everyMs) {
      state = turn.hear(strength, turnLimits.everyMs);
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
