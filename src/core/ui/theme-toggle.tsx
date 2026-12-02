"use client";

import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { setThemePreference } from "@/core/theme/actions";
import {
  THEME_COOKIE_MAX_AGE,
  THEME_COOKIE_NAME,
  type ThemePreference,
} from "@/core/theme/theme";
import { cn } from "@/core/lib/utils";

/** Applies a preference to <html> immediately (before the server round-trip). */
function applyTheme(pref: ThemePreference) {
  const prefersDark = window.matchMedia(
    "(prefers-color-scheme: dark)",
  ).matches;
  const dark = pref === "dark" || (pref === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
}

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
];

/**
 * `labelled` is the Account settings form: each choice spelled out, with a tap
 * target big enough for a finger. The compact icon-only switch is kept for the
 * placeholder panels. (Owner, 2026-12-03: the choice moved off the top bar.)
 */
export function ThemeToggle({ initial, labelled = false }: { initial: ThemePreference; labelled?: boolean }) {
  const [theme, setTheme] = useState<ThemePreference>(initial);

  function choose(pref: ThemePreference) {
    setTheme(pref);
    applyTheme(pref);
    // Mirror to the cookie so the next server render is correct with no flash.
    //
    // `react-hooks/immutability` reads any assignment to something declared outside
    // the component as mutating shared state, and cannot tell that `document.cookie`
    // is a browser API rather than a value React might be caching. This runs from a
    // CLICK, never during render, which is exactly where a side effect belongs — and
    // the write is the point: without it the next server render picks the old theme
    // and the page flashes. Narrowed to this one line rather than the file.
    // eslint-disable-next-line react-hooks/immutability
    document.cookie = `${THEME_COOKIE_NAME}=${pref}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax`;
    // Persist to the account (fire-and-forget; the UI already updated).
    void setThemePreference(pref);
  }

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-full border bg-card p-0.5",
        labelled ? "flex-wrap gap-1 rounded-xl p-1" : "gap-0.5",
      )}
      role="group"
      aria-label="Theme"
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => choose(value)}
          aria-label={labelled ? undefined : label}
          aria-pressed={theme === value}
          title={labelled ? undefined : label}
          className={cn(
            "flex items-center justify-center text-muted-foreground transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 hover:text-foreground",
            labelled ? "min-h-10 gap-2 rounded-lg px-4 text-sm font-medium" : "size-7 rounded-full",
            theme === value &&
              "bg-primary text-primary-foreground hover:text-primary-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
          {labelled ? label : null}
        </button>
      ))}
    </div>
  );
}
