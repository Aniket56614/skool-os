"use client";

import { useState, useSyncExternalStore } from "react";
import { Megaphone, X } from "lucide-react";

export type BannerItem = { id: string; title: string; body: string };

const STORAGE_KEY = "dismissed-platform-banners";

function readDismissed(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

const noopSubscribe = () => () => {};

/** Platform announcements shown as a banner until their end date; each can be dismissed (remembered per browser). */
export function PlatformBanners({ banners }: { banners: BannerItem[] }) {
  const stored = useSyncExternalStore(noopSubscribe, readDismissed, () => "[]");
  const [dismissedNow, setDismissedNow] = useState<string[]>([]);
  let dismissed: string[] = [];
  try {
    dismissed = [...(JSON.parse(stored) as string[]), ...dismissedNow];
  } catch {
    dismissed = dismissedNow;
  }

  const visible = banners.filter((b) => !dismissed.includes(b.id));
  if (visible.length === 0) return null;

  function dismiss(id: string) {
    const next = [...new Set([...dismissed, id])].slice(-50);
    setDismissedNow(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: dismissed for this visit only.
    }
  }

  return (
    <div className="mb-4 space-y-2 print:hidden">
      {visible.map((b) => (
        <div key={b.id} role="status" className="tone-blue flex items-start gap-2.5 rounded-lg border bg-tone/5 px-3.5 py-2.5 text-sm">
          <Megaphone className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{b.title}</p>
            <p className="mt-0.5 whitespace-pre-line text-muted-foreground">{b.body}</p>
          </div>
          <button
            type="button"
            onClick={() => dismiss(b.id)}
            aria-label={`Dismiss "${b.title}"`}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
