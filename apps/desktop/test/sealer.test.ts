import { describe, expect, it, vi } from "vitest";
import type { SealedAsk } from "../src/shared/bridge.ts";
import { Sealer } from "../src/main/sealer.ts";

const request = { kind: "password", digits: null, asking: "Teams wants your password", place: "Microsoft Teams", device: "RS-APP-CED" } as const;

describe("the sealer", () => {
  it("shows one card, hands back what she sealed once, and closes the card", async () => {
    const sealer = new Sealer({ seconds: 60, now: () => 1000 });
    const seen: (SealedAsk | null)[] = [];
    sealer.onChange((ask) => seen.push(ask));
    const waiting = sealer.ask(request, new AbortController().signal);
    const ask = sealer.view;
    expect(ask).toMatchObject({ ...request, until: 61_000, seconds: 60 });
    expect(sealer.answer("someone-else", "nope")).toBe(false);
    expect(sealer.answer(ask?.id ?? "", "hunter2")).toBe(true);
    expect(await waiting).toBe("hunter2");
    expect(sealer.answer(ask?.id ?? "", "again")).toBe(false);
    expect(sealer.view).toBeNull();
    expect(seen).toEqual([ask, null]);
  });

  it("gives nothing when she says not now, when the time runs out, or when the job stops", async () => {
    vi.useFakeTimers();
    try {
      const sealer = new Sealer({ seconds: 60 });
      const declined = sealer.ask(request, new AbortController().signal);
      sealer.answer(sealer.view?.id ?? "", null);
      expect(await declined).toBeNull();

      const late = sealer.ask(request, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await late).toBeNull();
      expect(sealer.view).toBeNull();

      const stop = new AbortController();
      const stopped = sealer.ask(request, stop.signal);
      stop.abort();
      expect(await stopped).toBeNull();
      expect(sealer.view).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes an older card when a new one opens", async () => {
    const sealer = new Sealer({ seconds: 60 });
    const first = sealer.ask(request, new AbortController().signal);
    const second = sealer.ask({ ...request, kind: "code", digits: 6 }, new AbortController().signal);
    expect(await first).toBeNull();
    expect(sealer.view?.kind).toBe("code");
    sealer.close();
    expect(await second).toBeNull();
  });
});
