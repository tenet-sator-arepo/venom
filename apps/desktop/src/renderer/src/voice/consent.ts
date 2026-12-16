import { useSyncExternalStore } from "react";

const allowedKey = "venom.voice.allowed";
const microphoneKey = "venom.voice.microphone";
const changed = "venom-voice-consent";

export function microphoneAllowed(): boolean {
  return window.localStorage.getItem(allowedKey) === "yes";
}

export function allowMicrophone(on: boolean): void {
  window.localStorage.setItem(allowedKey, on ? "yes" : "no");
  window.dispatchEvent(new Event(changed));
}

export function chosenMicrophone(): string | null {
  return window.localStorage.getItem(microphoneKey);
}

export function chooseMicrophone(id: string | null): void {
  if (id === null) {
    window.localStorage.removeItem(microphoneKey);
  } else {
    window.localStorage.setItem(microphoneKey, id);
  }
  window.dispatchEvent(new Event(changed));
}

function follow(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(changed, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(changed, listener);
  };
}

export const useMicrophoneAllowed = (): boolean => useSyncExternalStore(follow, microphoneAllowed);
export const useChosenMicrophone = (): string | null => useSyncExternalStore(follow, chosenMicrophone);
