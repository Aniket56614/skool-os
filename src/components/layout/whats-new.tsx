"use client";

import { useEffect, useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { dismissReleaseNotes, whatsNew, type WhatsNewNote } from "@/actions/release-notes";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * New "What's new" notes, shown once as a small panel after the page loads.
 * Closing it (either way) marks them seen for this user, on every device.
 */
export function WhatsNew() {
  const [notes, setNotes] = useState<WhatsNewNote[]>([]);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let alive = true;
    // A short pause so it never competes with the page itself.
    const t = setTimeout(() => {
      whatsNew()
        .then((n) => alive && setNotes(n))
        .catch(() => {});
    }, 1200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);
  const [, startTransition] = useTransition();
  const close = () => {
    setOpen(false);
    startTransition(() => dismissReleaseNotes());
  };
  if (notes.length === 0) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <DialogHeader className="border-b px-5 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Sparkles className="size-4.5" />
            </span>
            <div className="min-w-0">
              <DialogTitle>What&apos;s new in Skool OS</DialogTitle>
              <DialogDescription className="mt-0.5">
                {notes.length === 1 ? "One change" : `${notes.length} changes`} since you were last here.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <ol className="max-h-[55vh] overflow-y-auto px-5 py-4 scrollbar-thin">
          {notes.map((n, i) => (
            <li key={n.id} className="relative grid grid-cols-[0.75rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-1">
              {/* A thin rail joins the updates, newest first. */}
              {i < notes.length - 1 ? <span aria-hidden className="absolute top-3.5 bottom-0 left-1.25 w-px bg-border" /> : null}
              <span aria-hidden className="relative mt-1.5 size-2.5 rounded-full border-2 border-primary bg-background" />
              <div className="min-w-0">
                <p className="text-xs text-subtle-foreground tabular-nums">{n.date}</p>
                <p className="mt-0.5 text-sm font-semibold text-balance">{n.title}</p>
                <p className="mt-1 text-sm whitespace-pre-line text-pretty text-muted-foreground">{n.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <DialogFooter className="m-0 border-t px-5 py-3.5">
          <Button onClick={close} className="w-full sm:w-auto">
            Got it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
