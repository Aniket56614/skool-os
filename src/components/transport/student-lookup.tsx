"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowRightLeft, Bus, ChevronDown, Loader2, Phone, Plus, Search, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { assignStudentToRoute, removeStudentFromRoute, searchTransportStudents, type TransportStudentHit } from "@/actions/transport";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

export type RoutePlacement = {
  routeId: string;
  routeName: string;
  /** e.g. "34/40 seats" — shown next to the route so a full bus is obvious. */
  seats: string;
  full: boolean;
  stops: { id: string; label: string }[];
};

const MARK: Record<string, { label: string; tone: Tone }> = {
  PICKED_UP: { label: "On board", tone: "emerald" },
  ABSENT: { label: "Absent at pickup", tone: "amber" },
  NOT_BOARDING: { label: "Not boarding", tone: "neutral" },
  DROPPED: { label: "Dropped home", tone: "emerald" },
  NOT_DROPPED: { label: "Not dropped", tone: "rose" },
};

/**
 * "Which bus does this child take?" — the call a transport desk answers most.
 * Search by name or admission number; managers can assign, move or remove
 * the student right here without opening the route.
 */
export function StudentLookup({ placements, canManage }: { placements: RoutePlacement[]; canManage: boolean }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<TransportStudentHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const run = useCallback(async (q: string) => {
    const id = ++seq.current;
    if (q.trim().length < 2) {
      setHits(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await searchTransportStudents(q);
      if (id === seq.current) setHits(res.hits);
    } catch {
      if (id === seq.current) toast.error("Couldn't search right now. Try again.");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void run(query), 250);
    return () => clearTimeout(t);
  }, [query, run]);

  return (
    <div className="surface p-4">
      <label className="relative block">
        <span className="sr-only">Search students</span>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Student name or admission no."
          autoComplete="off"
          className="h-10 w-full rounded-lg border border-input bg-background pr-9 pl-9 text-sm outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
        />
        <span className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center">
          {loading ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          ) : null}
        </span>
      </label>

      {hits === null ? (
        <p className="mt-3 text-[0.8125rem] leading-snug text-muted-foreground">
          See a child&apos;s route, stop, timings and driver{canManage ? " — and assign or move them in one step" : ""}.
        </p>
      ) : hits.length === 0 ? (
        <p className="mt-3 text-[0.8125rem] text-muted-foreground">No active student matches “{query.trim()}”.</p>
      ) : (
        <ul className="mt-3 divide-y" aria-live="polite">
          {hits.map((h) => (
            <StudentHit key={h.id} hit={h} placements={placements} canManage={canManage} onChanged={() => run(query)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function StudentHit({ hit, placements, canManage, onChanged }: { hit: TransportStudentHit; placements: RoutePlacement[]; canManage: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState("");
  const [isPending, startTransition] = useTransition();
  const t = hit.transport;
  const marks = [t?.pickupStatus, t?.dropStatus].filter((m): m is string => !!m && !!MARK[m]);

  function save() {
    const [routeId, stopId] = choice.split(":");
    if (!routeId || !stopId) return;
    startTransition(async () => {
      const result = await assignStudentToRoute(routeId, { admissionNumber: hit.admissionNumber, stopId });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      setEditing(false);
      setChoice("");
      onChanged();
    });
  }

  function remove() {
    if (!t || !window.confirm(`Remove ${hit.name} from ${t.routeName}?`)) return;
    startTransition(async () => {
      const result = await removeStudentFromRoute(t.id);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.success ?? "Removed.");
      onChanged();
    });
  }

  return (
    <li className="py-3 first:pt-1 last:pb-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm leading-snug font-medium">{hit.name}</p>
          <p className="text-xs text-muted-foreground">
            {hit.classLabel} · {hit.admissionNumber}
          </p>
        </div>
        {t?.driverPhone ? (
          <a
            href={`tel:${t.driverPhone.replace(/[^\d+]/g, "")}`}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
            title={`Call ${t.driverName}`}
          >
            <Phone className="size-3.5" /> Driver
          </a>
        ) : null}
      </div>

      {t ? (
        <div className="mt-2 rounded-lg bg-muted/40 px-2.5 py-2 text-[0.8125rem]">
          <p className="flex items-start gap-1.5">
            <Bus className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.85} />
            <span className="min-w-0">
              <Link href={`/transport/routes/${t.routeId}`} className="font-medium hover:underline hover:underline-offset-4">
                {t.routeName}
              </Link>
              <span className="text-muted-foreground"> · Stop {t.stopLabel}</span>
            </span>
          </p>
          <p className="mt-1 pl-5 text-xs text-muted-foreground tabular-nums">
            {[t.pickupTime ? `Pickup ${t.pickupTime}` : null, t.dropTime ? `Drop ${t.dropTime}` : null, t.vehicle, t.driverName].filter(Boolean).join(" · ") || "No timings set"}
          </p>
          {marks.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1 pl-5">
              {marks.map((m) => (
                <span key={m} className={cn("rounded-md bg-tone/10 px-1.5 py-0.5 text-xs font-medium text-tone", toneClass(MARK[m].tone))}>
                  Today: {MARK[m].label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-muted-foreground">Not on school transport</p>
      )}

      {canManage ? (
        editing ? (
          <div className="mt-2 flex flex-col gap-2">
            <div className="relative">
              <select
                aria-label={`Route and stop for ${hit.name}`}
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                className={cn(
                  "h-9 w-full cursor-pointer appearance-none rounded-lg border border-input bg-background pr-9 pl-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
                  !choice && "text-muted-foreground"
                )}
              >
                <option value="">Choose route and stop…</option>
                {placements.map((p) => (
                  <optgroup key={p.routeId} label={`${p.routeName} (${p.seats}${p.full ? ", full" : ""})`}>
                    {p.stops.map((s) => (
                      <option key={s.id} value={`${p.routeId}:${s.id}`} disabled={t?.stopId === s.id}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)} disabled={isPending}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={save} disabled={isPending || !choice}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null} {t ? "Move" : "Assign"}
              </Button>
            </div>
          </div>
        ) : placements.length > 0 || t ? (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
            {placements.length > 0 ? (
              <button type="button" onClick={() => setEditing(true)} disabled={isPending} className="inline-flex items-center gap-1 font-medium text-primary hover:underline hover:underline-offset-4">
                {t ? <ArrowRightLeft className="size-3.5" /> : <Plus className="size-3.5" />} {t ? "Change stop or route" : "Assign to a route"}
              </button>
            ) : null}
            {t ? (
              <button type="button" onClick={remove} disabled={isPending} className="inline-flex items-center gap-1 text-muted-foreground hover:text-destructive">
                <UserMinus className="size-3.5" /> Remove
              </button>
            ) : null}
          </div>
        ) : null
      ) : null}
    </li>
  );
}
