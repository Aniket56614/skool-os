"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Gauge, X } from "lucide-react";
import { nearLimitStatus, type LimitStatus } from "@/actions/upgrade";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const DISMISS_KEY = "limit-notice-dismissed";
const DISMISS_DAYS = 7;

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * For school leaders: a slim banner when the school has used 90% or more of
 * a plan limit, pointing to the Plan page to ask for more. Fetched after the
 * page loads; dismissing hides it for a week on this browser.
 */
export function LimitNotice() {
  const [rows, setRows] = useState<LimitStatus>([]);
  useEffect(() => {
    if (dismissedRecently()) return;
    let alive = true;
    const t = setTimeout(() => {
      nearLimitStatus()
        .then((r) => alive && setRows(r))
        .catch(() => {});
    }, 1500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);
  if (rows.length === 0) return null;
  const full = rows.some((r) => r.pct >= 100);
  const dismiss = () => {
    setRows([]);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Private mode: hidden for this visit only.
    }
  };
  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex flex-col gap-3 rounded-lg border border-tone/30 bg-tone/5 px-3.5 py-3 text-sm sm:flex-row sm:items-center print:hidden",
        full ? "tone-rose" : "tone-amber"
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Gauge className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{full ? "Your school has reached a plan limit" : "Your school is close to a plan limit"}</p>
          <ul className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,15rem))]">
            {rows.map((r) => (
              <li key={r.label} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2 text-[0.8125rem]">
                  <span className="text-muted-foreground first-letter:uppercase">{r.label}</span>
                  <span className="font-medium tabular-nums">
                    {r.used.toLocaleString("en-IN")}
                    <span className="text-muted-foreground"> / {r.limit.toLocaleString("en-IN")}</span>
                  </span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-tone/15" aria-hidden>
                  <div className="h-full rounded-full bg-tone" style={{ width: `${Math.min(100, r.pct)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 max-sm:pl-6.5">
        <Button asChild size="sm" variant="outline">
          <Link href="/plan#usage">Request more</Link>
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Hide for a week" title="Hide for a week" onClick={dismiss}>
          <X />
        </Button>
      </div>
    </div>
  );
}
