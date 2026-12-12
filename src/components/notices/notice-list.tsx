"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteNotice } from "@/actions/notices";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge, statusTone } from "@/components/shared/status-badge";
import { toneClass } from "@/lib/tones";
import { cn } from "@/lib/utils";
import { ArrowUpRight, CalendarDays, Paperclip, Pencil, Search, Trash2, Users } from "lucide-react";
import type { NoticePriority } from "@prisma/client";

export type NoticeStatus = "LIVE" | "SCHEDULED" | "EXPIRED";

export type NoticeListItem = {
  id: string;
  title: string;
  description: string;
  priority: NoticePriority;
  status: NoticeStatus;
  publishDate: string;
  expiryDate: string | null;
  audiences: string[];
  attachmentCount: number;
  postedBy: string;
};

type Filter = "ALL" | "IMPORTANT" | NoticeStatus;

const STATUS_BADGE: Record<NoticeStatus, { label: string; tone: "emerald" | "blue" | "neutral" }> = {
  LIVE: { label: "Live", tone: "emerald" },
  SCHEDULED: { label: "Scheduled", tone: "blue" },
  EXPIRED: { label: "Expired", tone: "neutral" },
};

function isImportant(n: NoticeListItem) {
  return n.priority === "URGENT" || n.priority === "HIGH";
}

/**
 * The notice board: every notice as a full card with its whole message
 * visible — nothing clamped. Priority paints the card's left rail; managers
 * also see whether each notice is live, scheduled or expired.
 */
export function NoticeBoard({ items, canManage }: { items: NoticeListItem[]; canManage: boolean }) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");

  const counts = useMemo(
    () => ({
      ALL: items.length,
      IMPORTANT: items.filter(isImportant).length,
      LIVE: items.filter((n) => n.status === "LIVE").length,
      SCHEDULED: items.filter((n) => n.status === "SCHEDULED").length,
      EXPIRED: items.filter((n) => n.status === "EXPIRED").length,
    }),
    [items]
  );

  const options: { value: Filter; label: string }[] = canManage
    ? [
        { value: "ALL", label: `All ${counts.ALL}` },
        { value: "LIVE", label: `Live ${counts.LIVE}` },
        { value: "SCHEDULED", label: `Scheduled ${counts.SCHEDULED}` },
        { value: "EXPIRED", label: `Expired ${counts.EXPIRED}` },
      ]
    : [
        { value: "ALL", label: `All ${counts.ALL}` },
        { value: "IMPORTANT", label: `Important ${counts.IMPORTANT}` },
      ];

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((n) => {
      if (filter === "IMPORTANT" && !isImportant(n)) return false;
      if (filter !== "ALL" && filter !== "IMPORTANT" && n.status !== filter) return false;
      if (q && !n.title.toLowerCase().includes(q) && !n.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          label="Filter notices"
          value={filter}
          onChange={setFilter}
          options={options}
          className="w-full sm:w-auto [&_button]:px-1 sm:[&_button]:px-2.5"
        />
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notices"
            aria-label="Search notices"
            className="pl-9"
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching notices"
          description={query ? "Try a different search or filter." : "Nothing in this view right now."}
        />
      ) : (
        <ul className="space-y-3">
          {visible.map((n) => (
            <NoticeCard key={n.id} notice={n} canManage={canManage} />
          ))}
        </ul>
      )}
    </div>
  );
}

function NoticeCard({ notice: n, canManage }: { notice: NoticeListItem; canManage: boolean }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const urgent = n.priority === "URGENT";
  const expired = n.status === "EXPIRED";

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteNotice({ id: n.id });
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.success ?? "Notice deleted.");
        setConfirmOpen(false);
      }
    });
  }

  return (
    <li
      className={cn(
        "surface relative overflow-hidden pl-1",
        toneClass(statusTone(n.priority)),
        urgent && "border-tone/35 bg-tone/[0.05]",
        expired && "opacity-70"
      )}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-tone" />

      <article className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={n.priority} />
          {canManage ? (
            <StatusBadge status={n.status} label={STATUS_BADGE[n.status].label} tone={STATUS_BADGE[n.status].tone} />
          ) : null}
          <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5" />
            {n.publishDate}
            {n.expiryDate ? <span className="text-subtle-foreground">→ {n.expiryDate}</span> : null}
          </span>
        </div>

        <h2 className="text-title text-balance text-foreground">
          <Link href={`/notices/${n.id}`} className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">
            {n.title}
          </Link>
        </h2>

        <p className="max-w-3xl text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-pretty text-foreground/90 [overflow-wrap:anywhere]">
          {n.description}
        </p>

        <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
            {n.audiences.length > 0 ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <Users className="size-3.5" />
                {n.audiences.map((a) => (
                  <span key={a} className="rounded-md bg-muted/60 px-1.5 py-0.5 text-foreground/85 ring-1 ring-inset ring-border">
                    {a}
                  </span>
                ))}
              </span>
            ) : null}
            {n.attachmentCount > 0 ? (
              <span className="inline-flex items-center gap-1">
                <Paperclip className="size-3.5" />
                {n.attachmentCount} {n.attachmentCount === 1 ? "attachment" : "attachments"}
              </span>
            ) : null}
            <span className="truncate">By {n.postedBy}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button asChild variant="outline" size="sm">
              <Link href={`/notices/${n.id}`}>
                Open <ArrowUpRight />
              </Link>
            </Button>
            {canManage ? (
              <>
                <Button asChild variant="ghost" size="icon-sm" aria-label="Edit notice">
                  <Link href={`/notices/${n.id}/edit`}>
                    <Pencil />
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Delete notice"
                  className="text-destructive hover:text-destructive"
                  disabled={isPending}
                  onClick={() => setConfirmOpen(true)}
                >
                  <Trash2 />
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </article>

      {canManage ? (
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{n.title}”?</AlertDialogTitle>
              <AlertDialogDescription>
                The notice and its attachments are removed for everyone. This can’t be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} disabled={isPending}>
                {isPending ? "Deleting…" : "Delete notice"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </li>
  );
}
