"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowRight, Bus, Check, Clock3, MapPinned, Route as RouteIcon, ShieldCheck, TriangleAlert, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { Panel } from "@/components/shared/panel";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { displayTime } from "@/lib/school-day";
import { VEHICLE_CHECKS, type VehicleCheckKey } from "@/lib/transport/driver-ops-shared";
import { advanceDriverTrip, markTripStudent, saveDriverVehicleInspection, startDriverTrip, updateDriverTripStatus } from "@/actions/driver-operations";

type StudentRow = {
  id: string;
  firstName: string;
  lastName: string;
  className: string;
  sectionName: string;
  statusByDirection: { PICKUP: string | null; DROP: string | null };
  receivedByByDirection: { PICKUP: string | null; DROP: string | null };
};

type StopRow = {
  id: string;
  sequence: number;
  name: string;
  address: string | null;
  pickupTime: string | null;
  dropTime: string | null;
  students: StudentRow[];
};

type TripRow = {
  id: string;
  direction: "PICKUP" | "DROP";
  status: "IN_PROGRESS" | "DELAYED" | "COMPLETED" | "CANCELLED";
  currentStopSequence: number;
  startedAt: string;
  completedAt: string | null;
  delayReason: string | null;
};

const ATTENDANCE_LABELS: Record<string, string> = {
  PICKED_UP: "Picked up",
  ABSENT: "Absent",
  NOT_BOARDING: "Not boarding",
  DROPPED: "Dropped",
  NOT_DROPPED: "Not dropped",
};

const RECEIVED_BY = [
  ["PARENT", "Parent"],
  ["GUARDIAN", "Guardian"],
  ["AUTHORIZED_PERSON", "Authorized person"],
  ["OTHER", "Other"],
] as const;

function phoneTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export function DriverTripConsole({
  routeName,
  vehicleNumber,
  stops,
  trips,
  savedChecks,
  savedIssueNotes,
  savedCheckedAt,
  inspectionLocked = false,
}: {
  routeName: string;
  vehicleNumber: string;
  stops: StopRow[];
  trips: TripRow[];
  savedChecks: Record<string, boolean> | null;
  savedIssueNotes: string;
  savedCheckedAt: string | null;
  inspectionLocked?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [direction, setDirection] = useState<"PICKUP" | "DROP">("PICKUP");
  const [inspection, setInspection] = useState<Record<VehicleCheckKey, boolean | null>>(() =>
    Object.fromEntries(VEHICLE_CHECKS.map(({ key }) => [key, savedChecks?.[key] ?? null])) as Record<VehicleCheckKey, boolean | null>
  );
  const [issueNotes, setIssueNotes] = useState(savedIssueNotes);
  const [delayReason, setDelayReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [receivedByChoice, setReceivedByChoice] = useState<Record<string, string>>({});
  const trip = trips.find((item) => item.direction === direction) ?? null;
  const activeStops = stops.map((stop) => ({
    ...stop,
    students: stop.students.map((student) => ({
      ...student,
      status: student.statusByDirection[direction],
      receivedBy: student.receivedByByDirection[direction],
    })),
  }));
  const allChecksDone = VEHICLE_CHECKS.every(({ key }) => inspection[key] !== null);
  const vehicleReady = VEHICLE_CHECKS.every(({ key }) => inspection[key] === true);
  const currentStop = trip ? activeStops.find((stop) => stop.sequence === trip.currentStopSequence) ?? null : null;
  const completeCount = activeStops.reduce((sum, stop) => sum + stop.students.filter((student) => student.status !== null).length, 0);
  const totalStudents = activeStops.reduce((sum, stop) => sum + stop.students.length, 0);

  function runAction(work: () => Promise<{ error?: string; success?: string }>) {
    startTransition(async () => {
      const result = await work();
      if (result.error) return void toast.error(result.error);
      toast.success(result.success ?? "Saved.");
    });
  }

  function saveInspection() {
    if (!allChecksDone) return void toast.error("Choose OK or Issue for every checklist item.");
    const checks = Object.fromEntries(VEHICLE_CHECKS.map(({ key }) => [key, inspection[key] === true]));
    runAction(() => saveDriverVehicleInspection(checks, issueNotes));
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border bg-card px-4 py-3 text-base shadow-sm">
        <span className="flex items-center gap-2 font-semibold"><Bus className="size-5 text-primary" />Bus {vehicleNumber}</span>
        <span className="flex items-center gap-2 text-muted-foreground"><RouteIcon className="size-5" />{routeName}</span>
        <span className="flex items-center gap-2 text-muted-foreground"><Users className="size-5" />{totalStudents} children</span>
      </div>

      <Panel title="Your trip" description="Follow one step at a time." icon={Clock3}>
        <div className="mb-5 grid grid-cols-2 gap-3" role="group" aria-label="Choose your trip">
          {(["PICKUP", "DROP"] as const).map((type) => (
            <Button key={type} className="h-14 text-base font-bold" variant={direction === type ? "secondary" : "outline"} aria-pressed={direction === type} onClick={() => setDirection(type)}>
              {type === "PICKUP" ? "Pick up children" : "Drop off children"}
            </Button>
          ))}
        </div>

        <div className="mb-4 flex flex-col items-stretch gap-3 rounded-2xl border bg-muted/25 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-center gap-3">
            <div className={cn("flex size-10 items-center justify-center rounded-xl", trip?.status === "COMPLETED" ? "bg-emerald/10 text-emerald" : trip?.status === "DELAYED" ? "bg-amber/10 text-amber" : "bg-primary/10 text-primary")}>
              {trip?.status === "COMPLETED" ? <Check className="size-5" /> : trip?.status === "DELAYED" ? <TriangleAlert className="size-5" /> : <Bus className="size-5" />}
            </div>
            <div>
              <p className="text-lg font-bold">{trip ? (trip.status === "COMPLETED" ? "This trip is done" : trip.status === "DELAYED" ? "Trip is paused" : trip.status === "CANCELLED" ? "Trip was stopped" : "You are on your way") : vehicleReady ? "Ready to go" : "Check the bus first"}</p>
              <p className="text-base text-muted-foreground">{trip ? `Started at ${phoneTime(trip.startedAt)}` : vehicleReady ? "Bus check is done" : "Check the bus before you leave."}</p>
              {trip?.delayReason ? <p className="mt-1 text-sm text-muted-foreground">{trip.delayReason}</p> : null}
            </div>
          </div>
          {trip && trip.status === "IN_PROGRESS" ? <StatusBadge status="IN_PROGRESS" label="In progress" /> : null}
          {trip && trip.status !== "IN_PROGRESS" ? <StatusBadge status={trip.status} label={trip.status === "COMPLETED" ? "Completed" : trip.status === "DELAYED" ? "Delayed" : "Cancelled"} /> : null}
          {!trip || trip.status === "CANCELLED" ? (
            <Button className="min-h-14 text-base font-bold" disabled={isPending || !vehicleReady || stops.length === 0} onClick={() => runAction(() => startDriverTrip(direction))}>
              {trip ? "Start again" : "Start my trip"} <ArrowRight className="size-5" />
            </Button>
          ) : null}
        </div>

        {!trip && !vehicleReady ? <p className="mb-4 rounded-lg border border-amber/25 bg-amber/5 px-3 py-2 text-sm text-muted-foreground">All eight checks must be OK before a trip can start. If you find an issue, report it below and wait for the transport manager.</p> : null}

        {trip?.status === "IN_PROGRESS" && currentStop ? (
          <div className="mb-5 rounded-lg border border-primary/25 bg-primary/5 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
              <p className="text-base font-semibold text-primary">STOP {currentStop.sequence} OF {stops.length}</p>
                <h3 className="mt-1 font-heading text-2xl font-bold">{currentStop.name}</h3>
                <p className="mt-1 text-base text-muted-foreground">{direction === "PICKUP" ? "Pick up" : "Drop off"} · {displayTime(direction === "PICKUP" ? currentStop.pickupTime : currentStop.dropTime) || "No time set"}</p>
              </div>
                <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(currentStop.address || currentStop.name)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border bg-card px-4 text-base font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <MapPinned className="size-5" /> Open map
              </a>
            </div>
            {currentStop.students.length > 0 ? (
              <ul className="mt-4 divide-y rounded-lg border bg-card">
                {currentStop.students.map((student) => (
                  <li key={student.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5">
                    <div className="min-w-0">
                      <p className="text-lg font-bold">{student.firstName} {student.lastName}</p>
                      <p className="text-base text-muted-foreground">Class {student.className} {student.sectionName}</p>
                      {direction === "DROP" && (student.statusByDirection.PICKUP === "ABSENT" || student.statusByDirection.PICKUP === "NOT_BOARDING") ? (
                        <p className="mt-1 text-sm font-medium text-amber">Did not board this morning</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {student.status ? <StatusBadge status={student.status} label={ATTENDANCE_LABELS[student.status] ?? student.status} /> : null}
                      {direction === "PICKUP" ? (
                        <>
                          <Button className="min-h-12 flex-1 text-base font-bold" variant={student.status === "PICKED_UP" ? "secondary" : "outline"} disabled={isPending} onClick={() => runAction(() => markTripStudent(trip.id, student.id, "PICKED_UP"))}>Got on bus</Button>
                          <Button className="min-h-12 flex-1 text-base font-bold" variant={student.status === "ABSENT" ? "secondary" : "outline"} disabled={isPending} onClick={() => runAction(() => markTripStudent(trip.id, student.id, "ABSENT"))}>Not here</Button>
                        </>
                      ) : (
                        <>
                          <select aria-label={`Received by for ${student.firstName} ${student.lastName}`} className="h-9 min-w-36 rounded-lg border border-input bg-card px-2 text-sm" value={receivedByChoice[student.id] ?? student.receivedBy ?? "PARENT"} onChange={(event) => setReceivedByChoice((state) => ({ ...state, [student.id]: event.currentTarget.value }))}>
                            {RECEIVED_BY.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                          <Button className="min-h-12 flex-1 text-base font-bold" variant={student.status === "DROPPED" ? "secondary" : "outline"} disabled={isPending} onClick={() => runAction(() => markTripStudent(trip.id, student.id, "DROPPED", (receivedByChoice[student.id] ?? student.receivedBy ?? "PARENT") as "PARENT" | "GUARDIAN" | "AUTHORIZED_PERSON" | "OTHER"))}>Handed over</Button>
                          <Button className="min-h-12 flex-1 text-base font-bold" variant={student.status === "NOT_DROPPED" ? "secondary" : "outline"} disabled={isPending} onClick={() => runAction(() => markTripStudent(trip.id, student.id, "NOT_DROPPED"))}>Not here</Button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-4 text-sm text-muted-foreground">No students are assigned to this stop. You can continue.</p>}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">{completeCount} of {totalStudents} students recorded</p>
              <Button disabled={isPending || currentStop.students.some((student) => !student.status)} onClick={() => runAction(() => advanceDriverTrip(trip.id))}>
                {currentStop.id === activeStops.at(-1)?.id ? "Complete trip" : "Continue to next stop"} <ArrowRight className="size-4" />
              </Button>
            </div>
          </div>
        ) : null}

        {trip?.status === "DELAYED" ? <Button disabled={isPending} onClick={() => runAction(() => updateDriverTripStatus(trip.id, "IN_PROGRESS"))}>Resume trip</Button> : null}
        {trip?.status === "IN_PROGRESS" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <details className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium">Report a delay</summary>
              <div className="mt-3 space-y-2">
                <Textarea value={delayReason} onChange={(event) => setDelayReason(event.target.value)} placeholder="Brief reason (for example, heavy traffic)" maxLength={300} rows={2} />
                <Button size="sm" variant="outline" disabled={isPending || delayReason.trim().length < 3} onClick={() => runAction(() => updateDriverTripStatus(trip.id, "DELAYED", delayReason))}>Mark trip delayed</Button>
              </div>
            </details>
            <details className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-destructive">Cancel this trip</summary>
              <div className="mt-3 space-y-2">
                <Textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Reason for cancellation" maxLength={300} rows={2} />
                <Button size="sm" variant="destructive" disabled={isPending || cancelReason.trim().length < 3} onClick={() => runAction(() => updateDriverTripStatus(trip.id, "CANCELLED", cancelReason))}>Cancel trip</Button>
              </div>
            </details>
          </div>
        ) : null}
      </Panel>

      <Panel title="Pre-trip vehicle check" description={`Confirm the ${vehicleNumber} is safe to operate before each trip.`} icon={ShieldCheck}>
        {savedChecks && VEHICLE_CHECKS.every(({ key }) => savedChecks[key] === true) ? (
          <p className="mb-3 flex items-center gap-2 rounded-lg border border-emerald/25 bg-emerald/5 px-3 py-2 text-sm"><Check className="size-4 text-emerald" /> Vehicle check passed{savedCheckedAt ? ` at ${phoneTime(savedCheckedAt)}` : ""} for this service day.</p>
        ) : null}
        <ul className="divide-y rounded-lg border">
          {VEHICLE_CHECKS.map(({ key, label }) => (
            <li key={key} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-4">
              <span className="text-sm font-medium">{label}</span>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" aria-pressed={inspection[key] === true} disabled={inspectionLocked} onClick={() => setInspection((state) => ({ ...state, [key]: true }))} className={inspection[key] === true ? "border-emerald bg-emerald/15 text-emerald hover:bg-emerald/20 hover:text-emerald" : "text-muted-foreground"}>{inspection[key] === true ? <Check className="size-3.5" /> : null}OK</Button>
                <Button type="button" size="sm" variant="outline" aria-pressed={inspection[key] === false} disabled={inspectionLocked} onClick={() => setInspection((state) => ({ ...state, [key]: false }))} className={inspection[key] === false ? "border-destructive bg-destructive/15 text-destructive hover:bg-destructive/20 hover:text-destructive" : "text-muted-foreground"}>Issue</Button>
              </div>
            </li>
          ))}
        </ul>
        {Object.values(inspection).some((ok) => ok === false) ? (
          <div className="mt-3 space-y-2">
            <label htmlFor="inspection-notes" className="text-sm font-medium">Describe the issue</label>
            <Textarea id="inspection-notes" value={issueNotes} disabled={inspectionLocked} onChange={(event) => setIssueNotes(event.target.value)} placeholder="Tell the transport manager what needs attention." maxLength={500} rows={3} />
            <p className="text-xs text-muted-foreground">The transport manager will be notified. Once the issue is fixed, check that item again and mark it OK to start.</p>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{VEHICLE_CHECKS.filter(({ key }) => inspection[key] !== null).length} of {VEHICLE_CHECKS.length} checked</p>
          <Button variant="outline" disabled={isPending || !allChecksDone || inspectionLocked} onClick={saveInspection}>Save vehicle check</Button>
        </div>
      </Panel>

      <details className="rounded-2xl border bg-card px-4 py-3">
        <summary className="cursor-pointer text-base font-semibold">See all stops</summary>
        <div className="pt-4">
      <Panel title="All stops" description="Your stops in order." icon={MapPinned}>
        <ol className="space-y-0">
          {activeStops.map((stop, index) => {
            const isCurrent = trip?.status === "IN_PROGRESS" && trip.currentStopSequence === stop.sequence;
            const isDone = trip?.status === "COMPLETED" || (trip?.status === "IN_PROGRESS" && trip.currentStopSequence > stop.sequence);
            return (
              <li key={stop.id} className="relative flex gap-3 pb-5 last:pb-0">
                {index < stops.length - 1 ? <span aria-hidden className="absolute top-8 bottom-0 left-[0.95rem] w-px bg-border" /> : null}
                <span className={cn("relative z-1 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border bg-card", isDone && "border-emerald/35 bg-emerald/10 text-emerald", isCurrent && "border-primary/40 bg-primary/10 text-primary")}>
                  {isDone ? <Check className="size-4" /> : <span className="text-xs font-semibold tabular-nums">{stop.sequence}</span>}
                </span>
                <div className="min-w-0 flex-1 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{stop.name}</p>
                    <span className="text-sm text-muted-foreground">{displayTime(direction === "PICKUP" ? stop.pickupTime : stop.dropTime) || "Time not set"}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{stop.students.length} {stop.students.length === 1 ? "student" : "students"}{isCurrent ? ` · ${stop.students.filter((student) => student.status).length} recorded` : ""}</span>
                    <span>{trip ? (isDone ? "Completed" : isCurrent ? "Current stop" : "Upcoming") : "Scheduled"}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </Panel>
        </div>
      </details>
    </div>
  );
}
