"use client";

import { useEffect, useState } from "react";

type ThemeChoice = "light" | "dark";

/**
 * Tiny zero-dependency theme toggle. Automatic OS dark mode works via pure CSS
 * `@media (prefers-color-scheme: dark)` even before hydration or without JS.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeChoice | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("blogexpo-theme");
      if (saved === "dark" || saved === "light") {
        document.documentElement.classList.remove("light", "dark");
        document.documentElement.classList.add(saved);
        // Sync React state lazily only after reading persisted client preference.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setTheme(saved);
      }
    } catch {
      // Ignore storage access failures in private/restricted browsers.
    }
  }, []);

  function handleToggle() {
    const prefersDark =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const current = theme ?? (prefersDark ? "dark" : "light");
    const next: ThemeChoice = current === "dark" ? "light" : "dark";
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(next);
    setTheme(next);
    try {
      window.localStorage.setItem("blogexpo-theme", next);
    } catch {
      // Ignore storage access failures.
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label="Toggle color theme"
      className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      {theme === "dark" ? "Light" : theme === "light" ? "Dark" : "Theme"}
    </button>
  );
}
