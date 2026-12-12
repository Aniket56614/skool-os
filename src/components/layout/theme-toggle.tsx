"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const THEME_EVENT = "skool-theme-change";
type Theme = "system" | "light" | "dark";

function subscribe(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
}

function readTheme(): Theme {
  const value = document.documentElement.dataset.theme;
  return value === "light" || value === "dark" ? value : "system";
}

export function useColorTheme() {
  return useSyncExternalStore(subscribe, readTheme, () => "system" as Theme);
}

/** The server reads the same cookie on the next request, avoiding a theme flash. */
export function ThemeToggle({ className }: { className?: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon-lg"
      className={cn("shrink-0", className)}
      aria-label="Toggle light and dark mode"
      title="Toggle light and dark mode"
      onClick={() => {
        const current = readTheme();
        const dark = current === "dark" || (current === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
        const next = dark ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        document.cookie = `skool-theme=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
        window.dispatchEvent(new Event(THEME_EVENT));
      }}
    >
      <Sun aria-hidden className="theme-toggle-sun size-4.5" strokeWidth={1.75} />
      <Moon aria-hidden className="theme-toggle-moon size-4.5" strokeWidth={1.75} />
    </Button>
  );
}
