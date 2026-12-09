import { useCallback, useSyncExternalStore } from "react";
import { applyTheme, flipped, keepTheme, storedTheme, themeKey, type Theme } from "./theme.ts";

const listeners = new Set<() => void>();

let started = false;

function current(): Theme {
  return document.documentElement.dataset["theme"] === "light" ? "light" : "dark";
}

function set(theme: Theme): void {
  if (theme !== current()) {
    applyTheme(theme, document.documentElement);
  }
  for (const listener of listeners) {
    listener();
  }
}

function follow(): void {
  set(storedTheme(window.localStorage));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function startTheme(): void {
  applyTheme(storedTheme(window.localStorage), document.documentElement);
  if (started) {
    return;
  }
  started = true;
  window.addEventListener("storage", (event) => {
    if (event.key === themeKey || event.key === null) {
      follow();
    }
  });
  window.addEventListener("focus", follow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      follow();
    }
  });
}

export function useTheme(): { readonly theme: Theme; readonly toggle: () => void } {
  const theme = useSyncExternalStore(subscribe, current, () => "dark" as const);
  const toggle = useCallback(() => {
    const next = flipped(current());
    keepTheme(window.localStorage, next);
    set(next);
  }, []);
  return { theme, toggle };
}
