import { useEffect, useRef, useState } from "react";
import type { VenomBridge } from "../../shared/bridge.ts";
import { Call, type CallState, type Line } from "./voice/call.ts";
import { allowMicrophone, microphoneAllowed } from "./voice/consent.ts";
import { listen, play } from "./voice/sound.ts";
import { troubleWords, type VoicePlace } from "./voice/trouble.ts";

export function useVoice(bridge: VenomBridge, line: Line | null, working: boolean, open: boolean, place: VoicePlace = "computer"): { readonly call: CallState; readonly press: () => void; readonly end: () => void; readonly wait: () => void; readonly allow: () => void } {
  const [state, setState] = useState<CallState>({ phase: "away", heard: null, note: null });
  const latest = useRef({ line, working, open });
  latest.current = { line, working, open };
  const [call] = useState(
    () =>
      new Call({
        allowed: () => place === "phone" || microphoneAllowed(),
        trouble: troubleWords[place],
        allow: () => allowMicrophone(true),
        listen,
        hear: async (audio) => {
          const heard = await bridge.hear(audio);
          return heard.ok ? { ok: true, text: heard.text } : { ok: false, reason: heard.reason };
        },
        send: (text) => bridge.send(text, true),
        speak: async (words) => {
          const spoken = await bridge.speak(words);
          return spoken.ok ? spoken.audio : null;
        },
        play,
        working: () => latest.current.working,
        changed: setState,
      }),
  );
  useEffect(() => {
    const stop = bridge.onVoice((how) => {
      if (!latest.current.open) {
        return;
      }
      if (how === "name") {
        call.wake(latest.current.line);
      } else {
        call.press(latest.current.line);
      }
    });
    return () => {
      stop();
      call.end();
    };
  }, [bridge, call]);
  useEffect(() => call.saw(line), [call, line?.key, line?.words, line?.more, state.phase]);
  useEffect(() => {
    if (!open && state.phase !== "away" && state.phase !== "waiting") {
      call.end();
    }
  }, [call, open, state.phase]);
  const [hands] = useState(() => ({ press: () => call.press(latest.current.line), end: () => call.end(), wait: () => call.wait(latest.current.line), allow: () => call.allow() }));
  return { call: state, ...hands };
}
