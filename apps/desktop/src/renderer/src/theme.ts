export type Theme = "dark" | "light";

export const themeKey = "venom.theme";

export interface ThemeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function themeOf(saved: string | null): Theme {
  return saved === "light" ? "light" : "dark";
}

export function flipped(theme: Theme): Theme {
  return theme === "dark" ? "light" : "dark";
}

export function storedTheme(store: ThemeStore | null): Theme {
  try {
    return themeOf(store?.getItem(themeKey) ?? null);
  } catch {
    return "dark";
  }
}

export function keepTheme(store: ThemeStore | null, theme: Theme): void {
  try {
    store?.setItem(themeKey, theme);
  } catch {
    return;
  }
}

export function applyTheme(theme: Theme, root: { dataset: Record<string, string | undefined>; style: { colorScheme: string } }): void {
  root.dataset["theme"] = theme;
  root.style.colorScheme = theme;
}
