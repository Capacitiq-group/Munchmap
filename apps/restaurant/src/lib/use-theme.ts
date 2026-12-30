/**
 * Light/dark/system theme hook. Persisted to localStorage under
 * "munchmap-portal-theme"; system follows prefers-color-scheme live.
 *
 * The stored value is read after mount (never during the first render) so SSR
 * and the first client render always agree and hydration never mismatches.
 */

import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "munchmap-portal-theme";

function readStoredTheme(): ThemeChoice {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === "light" || raw === "dark" || raw === "system" ? raw : "system";
  } catch {
    return "system";
  }
}

function systemTheme(): ResolvedTheme {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  return choice === "system" ? systemTheme() : choice;
}

export function applyTheme(resolved: ResolvedTheme): void {
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = resolved;
}

export function useTheme(): {
  theme: ThemeChoice;
  resolved: ResolvedTheme;
  setTheme: (next: ThemeChoice) => void;
} {
  const [theme, setThemeState] = useState<ThemeChoice>("system");
  const [resolved, setResolved] = useState<ResolvedTheme>("light");

  // After mount: load the persisted choice, then keep `resolved` in sync.
  useEffect(() => {
    const stored = readStoredTheme();
    setThemeState(stored);
    const apply = () => {
      const r = resolveTheme(stored);
      setResolved(r);
      applyTheme(r);
    };
    apply();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (stored === "system") apply();
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const setTheme = useCallback((next: ThemeChoice) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // localStorage unavailable (private mode) — keep the in-memory choice.
    }
    setThemeState(next);
    const r = resolveTheme(next);
    setResolved(r);
    applyTheme(r);
  }, []);

  return { theme, resolved, setTheme };
}
