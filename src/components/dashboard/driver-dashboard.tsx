import Link from "next/link";
import { ArrowRight, Bus, Check, MapPinned, ShieldCheck, TriangleAlert, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { displayTime, schoolToday } from "@/lib/school-day";
import { timeOfDayGreeting } from "@/lib/greeting";
import { DashboardHero, type BriefItem } from "@/components/dashboard/dashboard-hero";
import { SectionTitle, StatRow } from "@/components/dashboard/stat-row";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { VEHICLE_CHECKS } from "@/lib/transport/driver-ops-shared";

type Direction = "PICKUP" | "DROP";
type TripState = { status: string; currentStopSequence: number; completedAt: Date | null };

const TRIP_NAME: Record<Direction, string> = { PICKUP: "Morning pickup", DROP: "Afternoon drop-off" };

function clock(date: Date) {
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** Days until a document expires, or null when it's not due within a month. */
function dueSoon(date: Date | null) {
  if (!date) return null;
  const days = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
  return days <= 30 ? days : null;
}

function tripLine(trip: TripState | undefined, stopCount: number) {
  if (!trip) return { text: "Not started", tone: "muted" as const };
  if (trip.status === "IN_PROGRESS") return { text: `On route · stop ${trip.currentStopSequence} of ${stopCount}`, tone: "primary" as const };
  if (trip.status === "DELAYED") return { text: "Delayed", tone: "amber" as const };
  if (trip.status === "CANCELLED") return { text: "Cancelled", tone: "rose" as const };
  return { text: trip.completedAt ? `Done at ${clock(trip.completedAt)}` : "Done", tone: "emerald" as const };
}

const LINE_TONE = { muted: "text-muted-foreground", primary: "text-primary", amber: "text-amber", rose: "text-rose", emerald: "text-emerald" } as const;
const DOT_TONE = { muted: "bg-border-strong", primary: "bg-primary", amber: "bg-amber", rose: "bg-rose", emerald: "bg-emerald" } as const;

export async function DriverDashboard({ schoolId, staffId, firstName }: { schoolId: string | null; staffId: string | null; firstName: string }) {
  const serviceDate = schoolToday();
  const driver = schoolId && staffId
    ? await prisma.driver.findFirst({
        where: { schoolId, staffId, isActive: true },
        include: {
          inspections: { where: { serviceDate }, select: { checks: true } },
          route: {
            include: {
              vehicle: true,
              stops: { orderBy: { sequence: "asc" }, include: { _count: { select: { students: true } } } },
              students: { select: { id: true } },
              trips: { where: { serviceDate }, include: { students: { select: { status: true } } }, orderBy: { startedAt: "desc" } },
            },
          },
        },
      })
    : null;
  const route = driver?.route;
  const greetingName = driver?.name.split(" ")[0] ?? firstName;

  if (!route || !route.vehicle) {
    return (
      <div>
        <DashboardHero greeting={timeOfDayGreeting()} firstName={greetingName} />
        <EmptyState icon={Bus} title="No vehicle or route assigned" description="Ask the transport manager to assign your route and vehicle. Your daily trip and student list will appear here." />
      </div>
    );
  }

  const vehicle = route.vehicle;
  const stops = route.stops;
  const totalStudents = route.students.length;
  const trips = { PICKUP: route.trips.find((t) => t.direction === "PICKUP"), DROP: route.trips.find((t) => t.direction === "DROP") };
  const activeTrip = route.trips.find((t) => t.status === "IN_PROGRESS" || t.status === "DELAYED");
  const finished = (t: TripState | undefined) => t?.status === "COMPLETED" || t?.status === "CANCELLED";
  const dutyDone = finished(trips.PICKUP) && finished(trips.DROP);
  const nextDirection: Direction = activeTrip?.direction ?? (finished(trips.PICKUP) ? "DROP" : "PICKUP");
  const timeOf = (stop: (typeof stops)[number] | undefined) => displayTime(nextDirection === "PICKUP" ? stop?.pickupTime : stop?.dropTime);

  const checks = driver?.inspections[0]?.checks as Record<string, unknown> | undefined;
  const failedChecks = checks ? VEHICLE_CHECKS.filter(({ key }) => checks[key] === false).length : 0;
  const checkDone = Boolean(checks) && failedChecks === 0;

  const pickedUp = trips.PICKUP?.students.filter((s) => s.status === "PICKED_UP").length ?? 0;
  const currentStop = activeTrip ? stops.find((s) => s.sequence === activeTrip.currentStopSequence) : undefined;

  const brief: BriefItem[] = [];
  if (failedChecks > 0) brief.push({ value: String(failedChecks), label: failedChecks === 1 ? "vehicle issue reported" : "vehicle issues reported", href: "/transport/trips", tone: "rose" });
  else if (!checkDone && !dutyDone) brief.push({ label: "Vehicle check not done", href: "/transport/trips", tone: "amber" });
  if (activeTrip?.status === "DELAYED") brief.push({ label: "Trip marked delayed", href: "/transport/trips", tone: "amber" });
  for (const [label, date] of [["Licence", driver?.licenseExpiry ?? null], ["Insurance", vehicle.insuranceExpiry], ["Fitness certificate", vehicle.fitnessExpiry]] as const) {
    const days = dueSoon(date);
    if (days !== null) brief.push({ label: days < 0 ? `${label} expired` : `${label} expires in ${days} ${days === 1 ? "day" : "days"}`, href: "/transport/vehicle", tone: days < 0 ? "rose" : "amber" });
  }

  // The one thing the driver should do next.
  const next = activeTrip
    ? {
        icon: activeTrip.status === "DELAYED" ? TriangleAlert : Bus,
        eyebrow: activeTrip.status === "DELAYED" ? `${TRIP_NAME[activeTrip.direction]} · paused` : `${TRIP_NAME[activeTrip.direction]} · on route`,
        title: currentStop?.name ?? "On route",
        detail: `Stop ${activeTrip.currentStopSequence} of ${stops.length}${timeOf(currentStop) ? ` · ${timeOf(currentStop)}` : ""}`,
        cta: activeTrip.status === "DELAYED" ? "Resume trip" : "Continue trip",
        href: "/transport/trips",
      }
    : dutyDone
      ? { icon: Check, eyebrow: "Duty complete", title: "All trips done for today", detail: "Thank you. Tomorrow's trips will show here.", cta: "Trip history", href: "/transport/history" }
      : !checkDone
        ? {
            icon: ShieldCheck,
            eyebrow: "Before you leave",
            title: failedChecks > 0 ? "Vehicle issue reported" : "Check the bus",
            detail: failedChecks > 0 ? "Wait for the transport manager, then re-check the item." : `${VEHICLE_CHECKS.length} safety checks on ${vehicle.registrationNumber}`,
            cta: failedChecks > 0 ? "Review check" : "Start vehicle check",
            href: "/transport/trips",
          }
        : {
            icon: Bus,
            eyebrow: "Up next",
            title: TRIP_NAME[nextDirection],
            detail: stops[0] ? `First stop ${stops[0].name}${timeOf(stops[0]) ? ` · ${timeOf(stops[0])}` : ""}` : "No stops added yet",
            cta: "Start trip",
            href: "/transport/trips",
          };
  const NextIcon = next.icon;
  const progress = activeTrip && stops.length > 0 ? Math.round(((activeTrip.currentStopSequence - 1) / stops.length) * 100) : null;

  const firstTime = displayTime(stops[0]?.pickupTime);
  const freeSeats = vehicle.capacity - totalStudents;

  return (
    <div>
      <DashboardHero
        greeting={timeOfDayGreeting()}
        firstName={greetingName}
        brief={brief}
        action={<span className="text-sm text-muted-foreground">{route.name} · {vehicle.registrationNumber}</span>}
      />

      <div className="space-y-10">
        <section aria-label="What's next" className="animate-rise card-surface overflow-hidden" style={{ "--stagger-delay": "180ms" } as React.CSSProperties}>
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex min-w-0 items-start gap-4">
              <span
                aria-hidden
                className={cn(
                  "flex size-12 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset",
                  dutyDone ? "bg-emerald/10 text-emerald ring-emerald/25"
                    : activeTrip?.status === "DELAYED" || failedChecks > 0 ? "bg-amber/10 text-amber ring-amber/25"
                      : "bg-primary/12 text-primary ring-primary/25"
                )}
              >
                <NextIcon className="size-6" strokeWidth={1.9} />
              </span>
              <div className="min-w-0">
                <p className="text-label">{next.eyebrow}</p>
                <h2 className="mt-1 font-heading text-2xl font-semibold tracking-[-0.02em] sm:text-[1.75rem]">{next.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{next.detail}</p>
              </div>
            </div>
            <Button asChild size="lg" variant={dutyDone ? "outline" : "default"} className="h-12 shrink-0 px-5 text-base max-sm:w-full">
              <Link href={next.href}>
                {next.cta}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>

          {progress !== null ? (
            <div className="px-5 pb-5 sm:px-6" aria-hidden>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(progress, 4)}%` }} />
              </div>
            </div>
          ) : null}

          <ul aria-label="Today's trips" className="grid divide-y border-t bg-muted/20 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            {(["PICKUP", "DROP"] as const).map((direction) => {
              const line = tripLine(trips[direction], stops.length);
              const first = displayTime(direction === "PICKUP" ? stops[0]?.pickupTime : stops[0]?.dropTime);
              return (
                <li key={direction} className="flex items-center justify-between gap-3 px-5 py-3.5 sm:px-6">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{TRIP_NAME[direction]}</p>
                    <p className={cn("mt-0.5 flex items-center gap-1.5 text-[0.8125rem]", LINE_TONE[line.tone])}>
                      <span aria-hidden className={cn("size-1.5 rounded-full", DOT_TONE[line.tone])} />
                      {line.text}
                    </p>
                  </div>
                  {first ? <span className="text-sm text-muted-foreground tabular-nums">{first}</span> : null}
                </li>
              );
            })}
          </ul>
        </section>

        <StatRow
          delay={260}
          label="Your route in numbers"
          stats={[
            {
              label: "Students",
              icon: Users,
              value: String(totalStudents),
              note: trips.PICKUP ? `${pickedUp} picked up today` : "On your route",
              noteTone: trips.PICKUP && pickedUp === totalStudents && totalStudents > 0 ? "emerald" : undefined,
              href: "/transport/students",
            },
            { label: "Stops", icon: MapPinned, value: String(stops.length), note: firstTime ? `First pickup ${firstTime}` : "Times not set" },
            {
              label: "Seats",
              icon: Bus,
              value: String(vehicle.capacity),
              note: freeSeats >= 0 ? `${freeSeats} free` : `${-freeSeats} over capacity`,
              noteTone: freeSeats < 0 ? "rose" : undefined,
              href: "/transport/vehicle",
            },
          ]}
        />

        <section aria-labelledby="route-title" className="animate-rise" style={{ "--stagger-delay": "420ms" } as React.CSSProperties}>
          <SectionTitle
            action={
              <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                <Link href="/transport/students">
                  My students <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            }
          >
            <span id="route-title">{nextDirection === "PICKUP" ? "Pickup stops" : "Drop-off stops"}</span>
          </SectionTitle>
          {stops.length === 0 ? (
            <p className="border-y py-6 text-sm text-muted-foreground">No stops have been added to your route yet.</p>
          ) : (
            <ol className="border-y">
              {stops.map((stop, index) => {
                const current = activeTrip?.direction === nextDirection && activeTrip.currentStopSequence === stop.sequence;
                const passed = activeTrip?.direction === nextDirection
                  ? activeTrip.currentStopSequence > stop.sequence
                  : trips[nextDirection]?.status === "COMPLETED";
                return (
                  <li key={stop.id} className="relative flex items-center gap-4 py-3">
                    {index < stops.length - 1 ? <span aria-hidden className="absolute top-[calc(50%+1rem)] left-4 h-[calc(100%-2rem)] w-px bg-border" /> : null}
                    <span
                      className={cn(
                        "relative flex size-8 shrink-0 items-center justify-center rounded-full border bg-card text-xs font-semibold tabular-nums text-muted-foreground",
                        passed && "border-emerald/30 bg-emerald/10 text-emerald",
                        current && "border-primary/40 bg-primary/15 text-primary ring-4 ring-primary/10"
                      )}
                    >
                      {passed ? <Check className="size-4" /> : stop.sequence}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-sm font-medium", passed && "text-muted-foreground")}>{stop.name}</p>
                      <p className="text-[0.8125rem] text-muted-foreground">
                        {stop._count.students} {stop._count.students === 1 ? "student" : "students"}
                        {current ? <span className="text-primary"> · you are here</span> : null}
                      </p>
                    </div>
                    <span className="text-sm text-muted-foreground tabular-nums">{timeOf(stop) || "—"}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
