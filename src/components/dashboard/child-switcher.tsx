"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "parent-dashboard-child";

const noopSubscribe = () => () => {};
function readSaved(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked (private mode); the first child is fine.
    return null;
  }
}

/**
 * One child at a time for parents with several: big tap targets that wrap
 * (never scroll sideways). The last child viewed is remembered on this device.
 */
export function ChildSwitcher({ tabs, panels }: { tabs: { id: string; label: string; initials: string }[]; panels: Record<string, ReactNode> }) {
  const [picked, setPicked] = useState<string | null>(null);
  // The last child viewed on this device; read after hydration so server and client markup match.
  const saved = useSyncExternalStore(noopSubscribe, readSaved, () => null);
  const active = [picked, saved].find((id) => id && tabs.some((t) => t.id === id)) ?? tabs[0]?.id;

  function pick(id: string) {
    setPicked(id);
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Not remembered, but still switched.
    }
  }

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Your children" className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`child-${t.id}`}
              onClick={() => pick(t.id)}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-full border py-1 pr-4 pl-1 text-sm font-medium transition-colors",
                on ? "border-primary/60 bg-primary/15 text-foreground" : "border-input text-muted-foreground hover:text-foreground"
              )}
            >
              <span className={cn("flex size-8 items-center justify-center rounded-full text-xs font-semibold", on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{t.initials}</span>
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div key={t.id} id={`child-${t.id}`} role="tabpanel" hidden={t.id !== active}>
          {panels[t.id]}
        </div>
      ))}
    </div>
  );
}
