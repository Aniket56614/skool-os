"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ErrorState({
  title = "Something went wrong",
  description = "We couldn't load this right now. Please try again in a moment.",
  onRetry,
  digest,
  compact = false,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  /** Server error digest, shown small so support can match it to logs. */
  digest?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "tone-rose relative flex flex-col items-center justify-center overflow-hidden rounded-xl border bg-card text-center",
        compact ? "gap-3 px-4 py-8" : "gap-4 px-6 py-16",
        className
      )}
    >
      <div className="relative flex size-11 items-center justify-center rounded-xl bg-tone/10 text-tone ring-1 ring-tone/20 ring-inset">
        <AlertTriangle className="size-5" strokeWidth={1.75} />
      </div>
      <div className="relative max-w-sm space-y-1">
        <p className="font-heading text-base font-semibold tracking-tight">{title}</p>
        <p className="text-[0.8125rem] text-pretty text-muted-foreground">{description}</p>
        {digest ? <p className="pt-1 font-mono text-[0.6875rem] text-subtle-foreground">Ref: {digest}</p> : null}
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="relative">
          <RotateCcw /> Try again
        </Button>
      ) : null}
    </div>
  );
}
