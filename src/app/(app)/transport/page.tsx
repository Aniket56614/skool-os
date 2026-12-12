import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Bus, ClipboardList, ClipboardPlus, Download, ExternalLink, IdCard, MapPinned, Phone, Route as RouteIcon, ShieldAlert, Timer, Upload, UserRound, Users, Wrench } from "lucide-react";
import { requireUser, requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { schoolToday } from "@/lib/school-day";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";
import { VEHICLE_CHECKS } from "@/lib/transport/driver-ops-shared";
import { canCreateTasks, taskAssigneeOptions } from "@/lib/task-assignees";
import { taskStatusLabel } from "@/lib/tasks";
import { daysUntil as daysUntilKey, shortDueDate } from "@/lib/homework";
import { personName, withProfileNames } from "@/lib/user-display";
import { createRoute, updateRoute } from "@/actions/transport";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { SectionTitle, StatRow, type DashboardStat } from "@/components/dashboard/stat-row";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/transport/form-dialog";
import { TaskFormDialog } from "@/components/tasks/task-form-dialog";
import { TransportTabs } from "@/components/transport/transport-tabs";
import { RouteBoard, type RouteCardData } from "@/components/transport/route-board";
import { StudentLookup, type RoutePlacement } from "@/components/transport/student-lookup";
import { daysUntil, expiryState, routeFields } from "@/components/transport/fields";

export const dynamic = "force-dynamic";

type Attention = { key: string; icon: LucideIcon; tone: Tone; title: string; detail?: string; href: string };

const ATTENTION_VISIBLE = 6;

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export default async function TransportPage() {
  const session = await requireUser();
  if (roleCan(session, "transport.viewOwn") && !roleCan(session, "transport.view")) {
    return <DriverRouteView schoolId={session.schoolId} staffId={session.staffId} />;
  }
  await requirePermission("transport.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "transport.manage");
  const canTask = canCreateTasks(session);
  const taskDriversOnly = !roleCan(session, "tasks.manage");
  const serviceDate = schoolToday();

  const [routes, vehicles, drivers, studentCount, driverTasks, taskAssignees] = await Promise.all([
    prisma.transportRoute.findMany({
      where: { schoolId },
      include: {
        vehicle: { select: { id: true, registrationNumber: true, capacity: true } },
        driver: { select: { id: true, name: true, phone: true, staff: { select: { userId: true } }, inspections: { where: { serviceDate }, select: { checks: true } } } },
        stops: { orderBy: { sequence: "asc" }, select: { id: true, sequence: true, name: true, pickupTime: true, dropTime: true } },
        trips: { where: { serviceDate }, select: { direction: true, status: true, currentStopSequence: true, delayReason: true, students: { select: { status: true } } } },
        _count: { select: { students: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.vehicle.findMany({ where: { schoolId }, include: { route: { select: { id: true } } }, orderBy: { registrationNumber: "asc" } }),
    prisma.driver.findMany({ where: { schoolId }, include: { route: { select: { id: true } } }, orderBy: { name: "asc" } }),
    prisma.studentTransport.count({ where: { schoolId } }),
    // Open tasks this person gave to drivers: the transport desk's follow-up list.
    canTask
      ? prisma.task.findMany({
          where: { schoolId, createdById: session.userId, assignedTo: { role: "DRIVER" }, status: { notIn: ["DONE", "APPROVED", "REJECTED"] } },
          select: { id: true, title: true, type: true, status: true, priority: true, dueDate: true, assignedTo: withProfileNames },
          orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
          take: 6,
        })
      : Promise.resolve([]),
    canTask ? taskAssigneeOptions(session, schoolId) : Promise.resolve([]),
  ]);

  const activeVehicles = vehicles.filter((v) => v.status === "ACTIVE");
  const activeDrivers = drivers.filter((d) => d.isActive);
  const activeRoutes = routes.filter((r) => r.isActive);
  const totalSeats = activeRoutes.reduce((s, r) => s + (r.vehicle?.capacity ?? 0), 0);

  // ---- Per-route view model ------------------------------------------------
  const cards: RouteCardData[] = routes.map((r) => {
    const total = r._count.students;
    const pickup = r.trips.find((t) => t.direction === "PICKUP");
    const drop = r.trips.find((t) => t.direction === "DROP");
    const stopName = (seq: number) => r.stops.find((s) => s.sequence === seq)?.name ?? "—";
    // The afternoon trip, once started, is the more current story.
    const current = drop ?? pickup;
    let trip: RouteCardData["trip"];
    if (!current) {
      trip = { label: "No trip started today", detail: null, tone: "neutral", live: false };
    } else {
      const isDrop = current === drop;
      const done = current.students.filter((s) => s.status === (isDrop ? "DROPPED" : "PICKED_UP")).length;
      const tally = `${done} of ${total} ${isDrop ? "dropped" : "on board"}`;
      if (current.status === "DELAYED") {
        trip = { label: isDrop ? "Drop-off delayed" : "Pickup delayed", detail: current.delayReason ?? `at ${stopName(current.currentStopSequence)}`, tone: "rose", live: true };
      } else if (current.status === "IN_PROGRESS") {
        trip = { label: isDrop ? "Dropping off" : "Picking up", detail: `at ${stopName(current.currentStopSequence)} · ${tally}`, tone: "primary", live: true };
      } else if (current.status === "CANCELLED") {
        trip = { label: isDrop ? "Drop-off cancelled" : "Pickup cancelled", detail: null, tone: "amber", live: false };
      } else {
        trip = { label: isDrop ? "Drop-off complete" : "Pickup complete", detail: tally, tone: "emerald", live: false };
      }
    }
    const inspection = r.driver?.inspections[0];
    const checks = inspection?.checks as Record<string, unknown> | undefined;
    const issues = checks ? VEHICLE_CHECKS.filter(({ key }) => checks[key] === false).length : 0;
    const pickups = r.stops.flatMap((s) => (s.pickupTime ? [s.pickupTime] : [])).sort();
    const drops = r.stops.flatMap((s) => (s.dropTime ? [s.dropTime] : [])).sort();
    return {
      id: r.id,
      name: r.name,
      isActive: r.isActive,
      vehicle: r.vehicle ? { registration: r.vehicle.registrationNumber, capacity: r.vehicle.capacity } : null,
      driver: r.driver ? { name: r.driver.name, phone: r.driver.phone } : null,
      attendant: r.attendantName,
      stops: r.stops.length,
      students: total,
      firstPickup: pickups[0] ?? null,
      lastDrop: drops.at(-1) ?? null,
      trip,
      check: { state: !r.driver ? "none" : !inspection ? "pending" : issues ? "issues" : "ok", issues },
      gaps: [!r.vehicle ? "No vehicle" : null, !r.driver ? "No driver" : null, r.stops.length === 0 ? "No stops" : null].filter((g): g is string => !!g),
    };
  });

  // ---- Today in numbers ----------------------------------------------------
  const live = cards.filter((c) => c.isActive && c.trip.live);
  const delayed = live.filter((c) => c.trip.tone === "rose");
  const tripsDone = routes.reduce((n, r) => n + r.trips.filter((t) => t.status === "COMPLETED").length, 0);
  const withDriver = cards.filter((c) => c.isActive && c.check.state !== "none");
  const checksDone = withDriver.filter((c) => c.check.state === "ok" || c.check.state === "issues").length;
  const checkIssues = withDriver.filter((c) => c.check.state === "issues");
  const allChecked = withDriver.length > 0 && checksDone === withDriver.length;
  const inMaintenance = vehicles.filter((v) => v.status === "MAINTENANCE").length;

  const stats: DashboardStat[] = [
    {
      label: "On the road",
      icon: Bus,
      value: String(live.length),
      note: delayed.length ? `${delayed.length} delayed` : tripsDone ? `${plural(tripsDone, "trip")} done today` : "No trips yet today",
      noteTone: delayed.length ? "rose" : undefined,
      href: "/transport/today",
    },
    {
      label: "Vehicle checks",
      icon: ShieldAlert,
      value: withDriver.length ? `${checksDone} / ${withDriver.length}` : "–",
      note: checkIssues.length
        ? `${plural(checkIssues.length, "vehicle")} with issues`
        : allChecked
          ? "All clear"
          : withDriver.length
            ? `${withDriver.length - checksDone} not done yet`
            : "No drivers assigned",
      noteTone: checkIssues.length ? "rose" : allChecked ? "emerald" : withDriver.length ? "amber" : undefined,
      href: "/transport/today",
    },
    {
      label: "Students riding",
      icon: Users,
      value: studentCount.toLocaleString("en-IN"),
      note: totalSeats > 0 ? `${Math.round((studentCount / totalSeats) * 100)}% of ${totalSeats.toLocaleString("en-IN")} seats` : undefined,
    },
    {
      label: "Fleet ready",
      icon: Wrench,
      value: `${activeVehicles.length} / ${vehicles.length}`,
      note: inMaintenance ? `${inMaintenance} in maintenance` : plural(activeDrivers.length, "active driver"),
      noteTone: inMaintenance ? "amber" : undefined,
      href: "/transport/vehicles",
    },
  ];

  // ---- Needs attention, most urgent first ----------------------------------
  const attention: Attention[] = [];
  for (const c of delayed) {
    attention.push({ key: `delay-${c.id}`, icon: Timer, tone: "rose", title: `${c.name}: ${c.trip.label.toLowerCase()}`, detail: c.trip.detail ?? undefined, href: "/transport/today" });
  }
  for (const c of checkIssues) {
    attention.push({
      key: `check-${c.id}`,
      icon: ShieldAlert,
      tone: "rose",
      title: `${c.vehicle?.registration ?? c.name} failed its vehicle check`,
      detail: `${plural(c.check.issues, "issue")} · ${c.name}`,
      href: "/transport/today",
    });
  }
  const docs = [
    ...vehicles.flatMap((v) =>
      (
        [
          ["Insurance", v.insuranceExpiry],
          ["Fitness certificate", v.fitnessExpiry],
        ] as const
      ).map(([what, date]) => ({ kind: "vehicle" as const, subject: v.registrationNumber, what, date }))
    ),
    ...drivers.map((d) => ({ kind: "driver" as const, subject: d.name, what: "Driving licence", date: d.licenseExpiry })),
  ]
    .filter((c): c is typeof c & { date: Date } => c.date !== null && ["expired", "soon"].includes(expiryState(c.date).tone))
    .map((c) => ({ ...c, days: daysUntil(c.date) }))
    .sort((a, b) => a.days - b.days);
  for (const d of docs) {
    attention.push({
      key: `doc-${d.kind}-${d.subject}-${d.what}`,
      icon: d.kind === "vehicle" ? Bus : IdCard,
      tone: d.days < 0 ? "rose" : "amber",
      title: `${d.subject}: ${d.what.toLowerCase()} ${d.days < 0 ? `expired ${plural(-d.days, "day")} ago` : d.days === 0 ? "expires today" : `expires in ${plural(d.days, "day")}`}`,
      detail: d.date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
      href: d.kind === "vehicle" ? "/transport/vehicles" : "/transport/drivers",
    });
  }
  for (const c of cards) {
    if (!c.isActive) continue;
    if (c.vehicle && c.students > c.vehicle.capacity) {
      attention.push({ key: `over-${c.id}`, icon: Users, tone: "rose", title: `${c.name} is over capacity`, detail: `${c.students} students, ${c.vehicle.capacity} seats`, href: `/transport/routes/${c.id}` });
    }
    if (c.gaps.length) {
      attention.push({ key: `gap-${c.id}`, icon: RouteIcon, tone: "amber", title: `${c.name} isn't ready to run`, detail: c.gaps.join(", "), href: `/transport/routes/${c.id}` });
    }
  }
  const idleVehicles = activeVehicles.filter((v) => !v.route).length;
  const idleDrivers = activeDrivers.filter((d) => !d.route).length;
  if (idleVehicles) attention.push({ key: "idle-vehicles", icon: Bus, tone: "neutral", title: `${plural(idleVehicles, "vehicle")} not on any route`, detail: "Free to assign", href: "/transport/vehicles" });
  if (idleDrivers) attention.push({ key: "idle-drivers", icon: UserRound, tone: "neutral", title: `${plural(idleDrivers, "driver")} not on any route`, detail: "Free to assign", href: "/transport/drivers" });
  const shownAttention = attention.slice(0, ATTENTION_VISIBLE);
  const moreAttention = attention.slice(ATTENTION_VISIBLE);

  // ---- Form options ----------------------------------------------------------
  // A vehicle or driver serves one route, so offer free ones (plus the route's own when editing).
  const vehicleOptions = (ownId?: string) =>
    activeVehicles.filter((v) => !v.route || v.id === ownId).map((v) => ({ value: v.id, label: `${v.registrationNumber} (${v.capacity} seats)` }));
  const driverOptions = (ownId?: string) => activeDrivers.filter((d) => !d.route || d.id === ownId).map((d) => ({ value: d.id, label: d.name }));

  const editors = Object.fromEntries(
    routes.map((r) => {
      const driverUserId = r.driver?.staff?.userId;
      const canTaskDriver = canTask && !!driverUserId && taskAssignees.some((a) => a.id === driverUserId);
      return [
        r.id,
        <>
          {canTaskDriver ? (
            <TaskFormDialog
              assignees={taskAssignees}
              driversOnly={taskDriversOnly}
              defaultAssigneeId={driverUserId}
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Give ${r.driver?.name} a task`} title={`Give ${r.driver?.name} a task`}>
                  <ClipboardPlus className="size-3.5" />
                </Button>
              }
            />
          ) : null}
          {canManage ? (
          <FormDialog
            key={r.id}
            title={`Edit ${r.name}`}
            mode="edit"
            fields={routeFields(vehicleOptions(r.vehicle?.id), driverOptions(r.driver?.id))}
            initial={{
              name: r.name,
              description: r.description ?? "",
              attendantName: r.attendantName ?? "",
              vehicleId: r.vehicle?.id ?? "",
              driverId: r.driver?.id ?? "",
              isActive: String(r.isActive),
            }}
            action={updateRoute.bind(null, r.id)}
          />
          ) : null}
        </>,
      ];
    })
  );

  const placements: RoutePlacement[] = activeRoutes
    .filter((r) => r.stops.length > 0)
    .map((r) => ({
      routeId: r.id,
      routeName: r.name,
      seats: r.vehicle ? `${r._count.students}/${r.vehicle.capacity} seats` : `${r._count.students} students`,
      full: !!r.vehicle && r._count.students >= r.vehicle.capacity,
      stops: r.stops.map((s) => ({ id: s.id, label: `${s.sequence}. ${s.name}${s.pickupTime ? ` · ${s.pickupTime}` : ""}` })),
    }));

  return (
    <div>
      <AutoRefresh />
      <PageHeader
        title="Transport"
        description="Today's trips, routes, seats and documents in one place."
        icon={Bus}
        actions={
          <>
            {canManage ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/transport/import">
                  <Upload className="h-4 w-4" /> Import students
                </Link>
              </Button>
            ) : null}
            {canTask ? (
              <TaskFormDialog
                assignees={taskAssignees}
                driversOnly={taskDriversOnly}
                trigger={
                  <Button variant="outline" size="sm">
                    <ClipboardPlus className="h-4 w-4" /> Driver task
                  </Button>
                }
              />
            ) : null}
            <Button asChild variant="outline" size="sm">
              <a href="/api/transport/students">
                <Download className="h-4 w-4" /> Export students
              </a>
            </Button>
            {canManage ? (
              <FormDialog title="Create route" mode="add" addLabel="New route" fields={routeFields(vehicleOptions(), driverOptions())} initial={{ isActive: "true" }} action={createRoute} />
            ) : null}
          </>
        }
      />
      <TransportTabs active="overview" />

      <div className="space-y-8">
        <StatRow stats={stats} label="Transport today" />

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
          {/* Side column comes first in the DOM so phones get lookup and alerts before the long route list. */}
          <aside className="min-w-0 space-y-8 lg:col-start-2 lg:row-start-1">
            <section aria-labelledby="lookup-title">
              <SectionTitle>
                <span id="lookup-title">Find a student</span>
              </SectionTitle>
              <StudentLookup placements={placements} canManage={canManage} />
            </section>

            <section aria-labelledby="attention-title">
              <SectionTitle>
                <span id="attention-title">
                  Needs attention {attention.length ? <span className="font-normal text-muted-foreground tabular-nums">· {attention.length}</span> : null}
                </span>
              </SectionTitle>
              {attention.length === 0 ? (
                <p className="surface flex items-center gap-2.5 px-4 py-3.5 text-sm text-muted-foreground">
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-emerald" /> Routes are set up and every document is current.
                </p>
              ) : (
                <div className="surface overflow-hidden">
                  <ul className="divide-y">
                    {shownAttention.map((a) => (
                      <AttentionRow key={a.key} item={a} />
                    ))}
                  </ul>
                  {moreAttention.length ? (
                    <details className="group border-t">
                      <summary className="cursor-pointer list-none px-4 py-2.5 text-[0.8125rem] font-medium text-primary group-open:hidden hover:underline hover:underline-offset-4 [&::-webkit-details-marker]:hidden">
                        Show {moreAttention.length} more
                      </summary>
                      <ul className="divide-y">
                        {moreAttention.map((a) => (
                          <AttentionRow key={a.key} item={a} />
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              )}
            </section>

            {canTask ? (
              <section aria-labelledby="driver-tasks-title">
                <SectionTitle
                  action={
                    <Link href="/tasks?view=created" className="text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground hover:underline hover:underline-offset-4">
                      All tasks
                    </Link>
                  }
                >
                  <span id="driver-tasks-title">
                    Driver tasks {driverTasks.length ? <span className="font-normal text-muted-foreground tabular-nums">· {driverTasks.length === 6 ? "6+" : driverTasks.length} open</span> : null}
                  </span>
                </SectionTitle>
                {driverTasks.length === 0 ? (
                  <p className="surface px-4 py-3.5 text-sm text-muted-foreground">
                    No open tasks. Use <span className="font-medium text-foreground">Driver task</span> above, or the clipboard on a route card, to give a driver something to do.
                  </p>
                ) : (
                  <ul className="surface divide-y overflow-hidden">
                    {driverTasks.map((t) => (
                      <DriverTaskRow key={t.id} task={t} />
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
          </aside>

          <section aria-labelledby="routes-title" className="min-w-0 lg:col-start-1 lg:row-start-1">
            <SectionTitle>
              <span id="routes-title">
                Routes <span className="font-normal text-muted-foreground tabular-nums">· {routes.length}</span>
              </span>
            </SectionTitle>
            <RouteBoard routes={cards} editors={editors} />
          </section>
        </div>
      </div>
    </div>
  );
}

function DriverTaskRow({
  task: t,
}: {
  task: { id: string; title: string; type: "APPROVAL" | "GENERAL"; status: Parameters<typeof taskStatusLabel>[1]; priority: string; dueDate: Date | null; assignedTo: Parameters<typeof personName>[0] | null };
}) {
  const left = t.dueDate ? daysUntilKey(t.dueDate) : null;
  const urgent = t.priority === "URGENT" || t.priority === "HIGH";
  const due =
    t.dueDate && left !== null ? (left < 0 ? `overdue since ${shortDueDate(t.dueDate)}` : left === 0 ? "due today" : `due ${shortDueDate(t.dueDate)}`) : null;
  return (
    <li>
      <Link href={`/tasks/${t.id}`} className="flex items-start gap-3 px-4 py-3 transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40">
        <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-tone/10 text-tone", toneClass(urgent ? "rose" : "neutral"))}>
          <ClipboardList className="size-3.5" strokeWidth={1.9} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.8125rem] leading-snug font-medium text-foreground">{t.title}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {t.assignedTo ? personName(t.assignedTo) : "Unassigned"} · {taskStatusLabel(t.type, t.status)}
            {due ? <span className={cn(left! < 0 && "font-medium text-rose", left === 0 && "font-medium text-amber")}> · {due}</span> : null}
          </span>
        </span>
      </Link>
    </li>
  );
}

function AttentionRow({ item }: { item: Attention }) {
  const Icon = item.icon;
  return (
    <li>
      <Link href={item.href} className="flex items-start gap-3 px-4 py-3 transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40">
        <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-tone/10 text-tone", toneClass(item.tone))}>
          <Icon className="size-3.5" strokeWidth={1.9} />
        </span>
        <span className="min-w-0">
          <span className="block text-[0.8125rem] leading-snug font-medium text-foreground">{item.title}</span>
          {item.detail ? <span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span> : null}
        </span>
      </Link>
    </li>
  );
}

/** A driver sees only the route they are assigned to — stops and the students to pick up. */
async function DriverRouteView({ schoolId, staffId }: { schoolId: string | null; staffId: string | null }) {
  const driver =
    schoolId && staffId
      ? await prisma.driver.findFirst({
          where: { schoolId, staffId },
          include: {
            route: {
              include: {
                vehicle: { select: { registrationNumber: true, type: true } },
                stops: {
                  orderBy: { sequence: "asc" },
                  include: {
                    students: {
                      include: {
                        student: {
                          include: {
                            class: true,
                            section: true,
                            guardians: { where: { isPrimary: true }, include: { guardian: { select: { firstName: true, lastName: true, phone: true, relation: true } } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        })
      : null;
  const route = driver?.route;

  return (
    <div>
      <PageHeader title="My Route" description="Your assigned transport route and pickups." icon={Bus} tone="orange" actions={<Button asChild><Link href="/transport/trips">Today&apos;s trips</Link></Button>} />
      {!route ? (
        <EmptyState icon={RouteIcon} title="No route assigned" description="Ask the transport manager to assign you to a route." />
      ) : (
        <div className="space-y-4">
          <div className="card-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-heading text-lg font-semibold">{route.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">Vehicle: {route.vehicle?.registrationNumber ?? "not assigned"}</p>
                {route.attendantName ? <p className="mt-1 text-sm text-muted-foreground">Attendant: {route.attendantName}</p> : null}
              </div>
              <div className="flex gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1.5"><RouteIcon className="size-4 text-muted-foreground" />{route.stops.length} stops</span>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1.5"><Users className="size-4 text-muted-foreground" />{route.stops.reduce((count, stop) => count + stop.students.length, 0)} students</span>
              </div>
            </div>
          </div>
          {route.stops.map((stop) => (
            <div key={stop.id} className="card-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h3 className="font-heading font-semibold">
                  {stop.sequence}. {stop.name}
                </h3>
                <span className="text-sm text-muted-foreground">
                  {stop.pickupTime ? `Pickup ${stop.pickupTime}` : ""}
                  {stop.pickupTime && stop.dropTime ? " · " : ""}
                  {stop.dropTime ? `Drop ${stop.dropTime}` : ""}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                {stop.address ? <p className="text-sm text-muted-foreground">{stop.address}</p> : <span className="text-sm text-muted-foreground">Address not provided</span>}
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(stop.address || stop.name)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MapPinned className="size-4" /> Directions <ExternalLink className="size-3.5 text-muted-foreground" />
                </a>
              </div>
              {stop.students.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No students at this stop.</p>
              ) : (
                <ul className="mt-4 divide-y rounded-lg border">
                  {stop.students.map(({ id, student }) => {
                    const guardian = student.guardians[0]?.guardian;
                    const phone = guardian?.phone ?? student.emergencyContactPhone;
                    const contactName = guardian
                      ? `${guardian.relation}: ${guardian.firstName} ${guardian.lastName}`
                      : student.emergencyContactName;
                    return (
                      <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
                        <div className="min-w-0">
                          <p className="font-medium">{student.firstName} {student.lastName}</p>
                          <p className="text-sm text-muted-foreground">{student.class.name} {student.section.name}</p>
                          {contactName ? <p className="mt-1 text-xs text-muted-foreground">{contactName}</p> : null}
                        </div>
                        {phone ? (
                          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <Phone className="size-4" /> Call contact
                          </a>
                        ) : <span className="text-xs text-muted-foreground">No contact phone on file</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
