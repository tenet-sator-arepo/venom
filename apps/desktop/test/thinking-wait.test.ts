import { describe, expect, it } from "vitest";
import type { Api, RequestOptions } from "../src/main/api.ts";
import { GatewayClient, partMs, thinkingMs } from "../src/main/gateway-client.ts";
import { computerLink } from "../src/main/live-link.ts";

describe("waiting long enough for VENOM to think", () => {
  it("gives understanding and part reading more time than the brain itself takes", async () => {
    const waits = new Map<string, number | undefined>();
    const api = {
      async request(_method: string, path: string, options: RequestOptions<unknown> = {}) {
        waits.set(path, options.timeoutMs);
        return { ok: false, code: "network", reason: "Offline." };
      },
    } as unknown as Api;
    const client = new GatewayClient({ api, link: computerLink });

    await client.comprehend({ job: "Sum up the book", files: [], notes: [], talk: [], opened: [] });
    await client.readPart({ name: "book.pdf", part: 1, of: 2, text: "Fees." });

    expect(waits.get("/v1/comprehend")).toBe(thinkingMs);
    expect(waits.get("/v1/digest")).toBe(partMs);
    expect(thinkingMs).toBeGreaterThan(90_000);
    expect(partMs).toBeGreaterThan(60_000);
  });
});
