import { describe, expect, it } from "vitest";
import { applyTheme, flipped, keepTheme, storedTheme, themeKey, themeOf, type ThemeStore } from "../src/renderer/src/theme.ts";

function memoryStore(start: Record<string, string> = {}): ThemeStore & { readonly saved: Record<string, string> } {
  const saved = { ...start };
  return { saved, getItem: (key) => saved[key] ?? null, setItem: (key, value) => void (saved[key] = value) };
}

const broken: ThemeStore = {
  getItem: () => {
    throw new Error("storage is off");
  },
  setItem: () => {
    throw new Error("storage is off");
  },
};

describe("theme", () => {
  it("starts dark unless light was kept", () => {
    expect(themeOf(null)).toBe("dark");
    expect(themeOf("purple")).toBe("dark");
    expect(themeOf("light")).toBe("light");
  });

  it("flips between dark and light", () => {
    expect(flipped("dark")).toBe("light");
    expect(flipped("light")).toBe("dark");
  });

  it("keeps the chosen theme and reads it back", () => {
    const store = memoryStore();
    keepTheme(store, "light");
    expect(store.saved[themeKey]).toBe("light");
    expect(storedTheme(store)).toBe("light");
  });

  it("falls back to dark when storage cannot be used", () => {
    expect(storedTheme(broken)).toBe("dark");
    expect(storedTheme(null)).toBe("dark");
    expect(() => keepTheme(broken, "light")).not.toThrow();
  });

  it("marks the page with the theme", () => {
    const root = { dataset: {} as Record<string, string | undefined>, style: { colorScheme: "" } };
    applyTheme("light", root);
    expect(root.dataset["theme"]).toBe("light");
    expect(root.style.colorScheme).toBe("light");
  });
});
