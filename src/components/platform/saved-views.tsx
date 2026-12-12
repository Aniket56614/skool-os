"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Bookmark, BookmarkPlus, X } from "lucide-react";
import { deleteView, saveView } from "@/actions/saved-views";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ViewChip = { id: string | null; name: string; query: string };

/**
 * One row of views above the Schools filters: a few built-in ones, then the
 * Super Admin's own saved views (removable), and "Save view" while a filter
 * is applied. The view matching the current filters is highlighted.
 */
export function SavedViewsBar({ presets, views, current }: { presets: ViewChip[]; views: ViewChip[]; current: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();
  const matches = (v: ViewChip) => sameQuery(v.query, current);
  const canSave = !!current && ![...presets, ...views].some(matches);

  const chip = (v: ViewChip, removable: boolean) => {
    const active = matches(v);
    return (
      <li key={v.id ?? v.name} className="flex">
        <Link
          href={`/platform/schools?${v.query}`}
          aria-current={active ? "page" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 border py-1.5 pl-3 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            removable ? "rounded-l-full pr-2" : "rounded-full pr-3",
            active ? "border-primary/40 bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground"
          )}
        >
          {removable ? <Bookmark className="size-3.5" aria-hidden /> : null}
          {v.name}
        </Link>
        {removable ? (
          <button
            type="button"
            disabled={isPending}
            aria-label={`Remove view ${v.name}`}
            onClick={() =>
              startTransition(async () => {
                const r = await deleteView(v.id!);
                if (r.error) toast.error(r.error);
              })
            }
            className={cn(
              "-ml-px flex items-center rounded-r-full border px-2 transition-colors hover:text-foreground disabled:opacity-50",
              active ? "border-primary/40 bg-primary/10 text-primary" : "bg-card text-subtle-foreground hover:border-border-strong"
            )}
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul aria-label="Views" className="flex flex-wrap gap-2">
        <li className="flex">
          <Link
            href="/platform/schools?reset=1"
            aria-current={!current ? "page" : undefined}
            className={cn(
              "inline-flex items-center rounded-full border px-3 py-1.5 text-[0.8125rem] transition-colors",
              !current ? "border-primary/40 bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground"
            )}
          >
            All schools
          </Link>
        </li>
        {presets.map((v) => chip(v, false))}
        {views.map((v) => chip(v, true))}
      </ul>
      {canSave ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button size="sm" variant="ghost" className="rounded-full" />}>
            <BookmarkPlus /> Save view
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={8} className="w-[min(18rem,calc(100vw-1.5rem))] p-3">
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                startTransition(async () => {
                  const r = await saveView({ scope: "schools", name, query: current });
                  if (r.error) return void toast.error(r.error);
                  toast.success(r.success);
                  setName("");
                  setOpen(false);
                });
              }}
            >
              <label htmlFor="view-name" className="text-sm font-medium">
                Name this view
              </label>
              <Input id="view-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. VIP renewals" />
              <p className="text-xs text-muted-foreground">Saves the filters you have now. Only you see your views.</p>
              <Button type="submit" size="sm" loading={isPending} className="w-full">
                Save view
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}

function sameQuery(a: string, b: string) {
  const norm = (q: string) => [...new URLSearchParams(q).entries()].filter(([, v]) => v).sort().map(([k, v]) => `${k}=${v}`).join("&");
  return norm(a) === norm(b);
}
