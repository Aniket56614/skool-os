"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Bus, Clock3, MapPin, Phone, Route as RouteIcon, Search, ShieldAlert, ShieldCheck, UserRound, X } from "lucide-react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { EmptyState } from "@/components/shared/empty-state";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

export type RouteCardData = {
  id: string;
  name: string;
  isActive: boolean;
  vehicle: { registration: string; capacity: number } | null;
  driver: { name: string; phone: string } | null;
  attendant: string | null;
  stops: number;
  students: number;
  /** Earliest pickup and latest drop across stops, "HH:MM". */
  firstPickup: string | null;
  lastDrop: string | null;
  trip: { label: string; detail: string | null; tone: Tone; live: boolean };
  check: { state: "ok" | "issues" | "pending" | "none"; issues: number };
  gaps: string[];
};

type Filter = "all" | "live" | "setup" | "inactive";

function needsSetup(r: RouteCardData) {
  return r.isActive && (r.gaps.length > 0 || (r.vehicle !== null && r.students > r.vehicle.capacity));
}

/** Every route as a card, with a quick search and filters for the common questions. */
export function RouteBoard({ routes, editors }: { routes: RouteCardData[]; editors?: Record<string, ReactNode> }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const counts = useMemo(
    () => ({
      live: routes.filter((r) => r.trip.live).length,
      setup: routes.filter(needsSetup).length,
      inactive: routes.filter((r) => !r.isActive).length,
    }),
    [routes]
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routes.filter((r) => {
      if (filter === "live" && !r.trip.live) return false;
      if (filter === "setup" && !needsSetup(r)) return false;
      if (filter === "inactive" && r.isActive) return false;
      if (!q) return true;
      return [r.name, r.vehicle?.registration, r.driver?.name, r.attendant].some((v) => v?.toLowerCase().includes(q));
    });
  }, [routes, query, filter]);

  if (routes.length === 0) {
    return <EmptyState icon={RouteIcon} title="No routes yet" description="Create a route, then add its stops and assign a vehicle, driver and students." />;
  }

  return (
    <div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative block sm:w-64">
          <span className="sr-only">Search routes</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Route, vehicle or driver"
            className="h-9 w-full rounded-lg border border-input bg-card pr-8 pl-9 text-sm shadow-card outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          ) : null}
        </label>
        <SegmentedControl<Filter>
          label="Filter routes"
          value={filter}
          onChange={setFilter}
          className="w-full sm:w-auto"
          options={[
            { value: "all", label: `All ${routes.length}` },
            { value: "live", label: `On road ${counts.live}` },
            { value: "setup", label: `Needs setup ${counts.setup}` },
            { value: "inactive", label: `Inactive ${counts.inactive}` },
          ]}
        />
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No routes match{query ? ` “${query.trim()}”` : " this filter"}.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map((r) => (
            <RouteCard key={r.id} route={r} editor={editors?.[r.id]} />
          ))}
        </ul>
      )}
    </div>
  );
}

function RouteCard({ route: r, editor }: { route: RouteCardData; editor?: ReactNode }) {
  const capacity = r.vehicle?.capacity ?? 0;
  const pct = capacity > 0 ? Math.min(100, Math.round((r.students / capacity) * 100)) : 0;
  const over = capacity > 0 && r.students > capacity;
  const seatTone: Tone = over ? "rose" : pct >= 90 ? "amber" : "primary";

  return (
    <li className={cn("surface surface-interactive group/route relative flex flex-col p-4 transition-colors", !r.isActive && "opacity-70")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-[0.9375rem] leading-snug font-semibold">
            <Link href={`/transport/routes/${r.id}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
              {r.name}
            </Link>
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Bus className="size-3.5" strokeWidth={1.85} />
              {r.vehicle?.registration ?? "No vehicle"}
            </span>
            <span className="inline-flex items-center gap-1">
              <UserRound className="size-3.5" strokeWidth={1.85} />
              {r.driver?.name ?? "No driver"}
            </span>
          </p>
        </div>
        <div className="relative z-10 -mt-1 -mr-1 flex shrink-0 items-center gap-0.5">
          {r.driver ? (
            <a
              href={`tel:${r.driver.phone.replace(/[^\d+]/g, "")}`}
              aria-label={`Call ${r.driver.name}`}
              title={`Call ${r.driver.name}`}
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <Phone className="size-3.5" />
            </a>
          ) : null}
          {editor}
          <ArrowUpRight aria-hidden className="ml-0.5 size-4 text-subtle-foreground transition-[color,translate] group-hover/route:translate-x-0.5 group-hover/route:-translate-y-0.5 group-hover/route:text-foreground" />
        </div>
      </div>

      {/* Today */}
      <div className={cn("mt-3 flex items-start gap-2 rounded-lg bg-tone/8 px-2.5 py-2 text-[0.8125rem] ring-1 ring-tone/15 ring-inset", toneClass(r.isActive ? r.trip.tone : "neutral"))}>
        <span className="relative mt-1.5 flex size-2 shrink-0">
          {r.trip.live ? <span className="absolute inset-0 animate-ping rounded-full bg-tone opacity-60" /> : null}
          <span className="relative size-2 rounded-full bg-tone" />
        </span>
        <span className="min-w-0">
          <span className="font-medium text-foreground">{r.isActive ? r.trip.label : "Route is inactive"}</span>
          {r.isActive && r.trip.detail ? <span className="text-muted-foreground"> · {r.trip.detail}</span> : null}
        </span>
      </div>

      {/* Seats */}
      <div className="mt-3">
        <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[0.8125rem]">
          <span className="text-muted-foreground">Seats</span>
          <span className={cn("font-medium tabular-nums", over ? "text-rose" : "text-foreground")}>
            {r.students}
            {capacity > 0 ? <span className="font-normal text-muted-foreground"> / {capacity}</span> : <span className="font-normal text-muted-foreground"> students</span>}
          </span>
        </div>
        <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", toneClass(seatTone))}>
          <div className="h-full rounded-full bg-tone transition-[width] duration-500" style={{ width: `${capacity > 0 ? pct : 0}%` }} />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3.5" strokeWidth={1.85} />
          {r.stops} {r.stops === 1 ? "stop" : "stops"}
        </span>
        {r.firstPickup || r.lastDrop ? (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock3 className="size-3.5" strokeWidth={1.85} />
            {[r.firstPickup ? `Pickup ${r.firstPickup}` : null, r.lastDrop ? `Drop ${r.lastDrop}` : null].filter(Boolean).join(" · ")}
          </span>
        ) : null}
        {r.check.state === "ok" ? (
          <span className="inline-flex items-center gap-1 text-emerald">
            <ShieldCheck className="size-3.5" strokeWidth={1.85} /> Check OK
          </span>
        ) : r.check.state === "issues" ? (
          <span className="inline-flex items-center gap-1 font-medium text-rose">
            <ShieldAlert className="size-3.5" strokeWidth={1.85} /> {r.check.issues} check {r.check.issues === 1 ? "issue" : "issues"}
          </span>
        ) : r.check.state === "pending" && r.isActive ? (
          <span className="inline-flex items-center gap-1">
            <ShieldAlert className="size-3.5" strokeWidth={1.85} /> Check not done
          </span>
        ) : null}
      </div>

      {r.isActive && (r.gaps.length > 0 || over) ? (
        <div className="mt-3 flex flex-wrap gap-1.5 border-t pt-3">
          {[...r.gaps, ...(over ? [`${r.students - capacity} over capacity`] : [])].map((g) => (
            <span key={g} className={cn("inline-flex items-center gap-1 rounded-md bg-tone/10 px-1.5 py-0.5 text-xs font-medium text-tone", toneClass(over && g.includes("capacity") ? "rose" : "amber"))}>
              <AlertTriangle className="size-3" /> {g}
            </span>
          ))}
        </div>
      ) : null}
    </li>
  );
}
