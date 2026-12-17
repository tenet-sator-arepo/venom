export type MicrophoneTrouble = "blocked" | "missing" | "busy" | "muted" | "other";

export type VoicePlace = "computer" | "phone";

export const troubleWords: Readonly<Record<VoicePlace, Readonly<Record<MicrophoneTrouble, string>>>> = {
  computer: {
    blocked: "Windows is not letting me use your microphone, buddy. Open the Windows microphone page and turn it on for desktop apps.",
    missing: "I don't see a microphone on this computer, buddy. Plug one in and call me again.",
    busy: "Your microphone did not start, buddy. Another app may be holding it. Close that app, or choose another microphone in my Settings.",
    muted: "Your microphone is on, but it gives me only silence, buddy. Check its mute key.",
    other: "I can't reach your microphone, buddy. Open my Settings and press Test it, so we see why.",
  },
  phone: {
    blocked: "I'm not allowed to use the microphone, buddy. Tap the sign next to my address at the top, choose Permissions, and allow the microphone.",
    missing: "I can't find a microphone on this phone, buddy.",
    busy: "Your microphone did not start, buddy. Another app may be using it, such as a call. Close it and tap me again.",
    muted: "Your microphone gives me only silence, buddy. Check that it isn't covered or turned off.",
    other: "I can't reach your microphone, buddy. Load this page again and tap me once more.",
  },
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
