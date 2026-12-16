export type MicrophoneTrouble = "blocked" | "missing" | "busy" | "muted" | "other";

export const troubleWords: Readonly<Record<MicrophoneTrouble, string>> = {
  blocked: "Windows is not letting me use your microphone, buddy. Open the Windows microphone page and turn it on for desktop apps.",
  missing: "I don't see a microphone on this computer, buddy. Plug one in and call me again.",
  busy: "Your microphone did not start, buddy. Another app may be holding it. Close that app, or choose another microphone in my Settings.",
  muted: "Your microphone is on, but it gives me only silence, buddy. Check its mute key.",
  other: "I can't reach your microphone, buddy. Open my Settings and press Test it, so we see why.",
};

const named: Readonly<Record<string, MicrophoneTrouble>> = {
  NotAllowedError: "blocked",
  SecurityError: "blocked",
  NotFoundError: "missing",
  OverconstrainedError: "missing",
  NotReadableError: "busy",
  AbortError: "busy",
  TimeoutError: "busy",
};

export class MutedError extends Error {
  override readonly name = "MutedError";
}

export function troubleOf(error: unknown): MicrophoneTrouble {
  if (error instanceof MutedError) {
    return "muted";
  }
  return error instanceof Error ? (named[error.name] ?? "other") : "other";
}

export async function firstThatWorks<Way, Result>(ways: readonly Way[], attempt: (way: Way) => Promise<Result>, failed: (way: Way, error: unknown) => void): Promise<Result> {
  let last: unknown = new Error("There was no way to open the microphone.");
  for (const way of ways) {
    try {
      return await attempt(way);
    } catch (error) {
      failed(way, error);
      last = error;
      if (troubleOf(error) === "blocked") {
        break;
      }
    }
  }
  throw last;
}
