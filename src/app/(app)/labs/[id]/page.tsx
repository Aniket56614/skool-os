import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { LAB_TYPE_LABELS, canManageLab } from "@/lib/labs";
import { utcDay } from "@/lib/library";
import { addEquipment, bookLab, cancelBooking, deleteEquipment, deleteLab, updateEquipment, updateLab } from "@/actions/labs";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { RunActionButton } from "@/components/library/run-action-button";
import { formatDay } from "@/components/library/fields";
import { bookingFields, equipmentFields, labFields } from "@/components/labs/fields";
import { ArrowLeft, CalendarClock, FlaskConical, Wrench } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function LabDetailPage({ params }: PageProps<"/labs/[id]">) {
  const session = await requirePermission("labs.view");
  const { id } = await params;
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const today = utcDay();

  const lab = await prisma.lab.findFirst({
    where: { id, schoolId },
    include: {
      inCharge: { select: { firstName: true, lastName: true } },
      equipment: { orderBy: { name: "asc" } },
      bookings: {
        where: { date: { gte: today } },
        include: { section: { include: { class: true } }, bookedBy: { select: { email: true, staff: { select: { firstName: true, lastName: true } } } } },
        orderBy: [{ date: "asc" }, { startTime: "asc" }],
        take: 60,
      },
    },
  });
  if (!lab) notFound();

  const isLeadership = roleCan(session, "labs.manage");
  const canManage = canManageLab(session, lab);
  const canBook = roleCan(session, "labs.book") && lab.isActive;

  const [inChargeStaff, sections] = await Promise.all([
    isLeadership
      ? prisma.staff.findMany({
          where: { schoolId, employmentStatus: "ACTIVE", user: { role: { in: ["TEACHER", "LAB_ASSISTANT"] } } },
          select: { id: true, firstName: true, lastName: true, designation: true },
          orderBy: { firstName: "asc" },
        })
      : Promise.resolve([]),
    canBook
      ? prisma.section.findMany({ where: { schoolId }, include: { class: true }, orderBy: [{ class: { order: "asc" } }, { name: "asc" }] })
      : Promise.resolve([]),
  ]);
  const inChargeOptions = inChargeStaff.map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName} (${s.designation})` }));
  const sectionOptions = sections.map((s) => ({ value: s.id, label: `${s.class.name} ${s.name}` }));

  const bookingDays = new Map<string, typeof lab.bookings>();
  for (const b of lab.bookings) {
    const key = b.date.toISOString().slice(0, 10);
    bookingDays.set(key, [...(bookingDays.get(key) ?? []), b]);
  }

  const equipmentActions = (e: (typeof lab.equipment)[number]) =>
    canManage ? (
      <div className="flex shrink-0 justify-end gap-1">
        <FormDialog
          title={`Edit ${e.name}`}
          mode="edit"
          fields={equipmentFields}
          initial={{
            name: e.name,
            quantity: String(e.quantity),
            damagedQuantity: String(e.damagedQuantity),
            lastCheckedOn: e.lastCheckedOn ? e.lastCheckedOn.toISOString().slice(0, 10) : "",
            notes: e.notes ?? "",
          }}
          action={updateEquipment.bind(null, e.id)}
        />
        <ConfirmActionButton label="Remove item" confirmMessage={`Remove ${e.name} from ${lab.name}'s equipment list?`} action={deleteEquipment.bind(null, e.id)} />
      </div>
    ) : null;

  return (
    <div>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/labs">
            <ArrowLeft className="h-4 w-4" /> All labs
          </Link>
        </Button>
      </div>

      <PageHeader
        title={lab.name}
        description={[LAB_TYPE_LABELS[lab.type], lab.location, lab.capacity ? `${lab.capacity} seats` : null].filter(Boolean).join(" · ")}
        icon={FlaskConical}
        actions={
          isLeadership ? (
            <>
              <FormDialog
                title={`Edit ${lab.name}`}
                mode="edit"
                triggerLabel="Edit lab"
                fields={labFields(inChargeOptions)}
                initial={{
                  name: lab.name,
                  type: lab.type,
                  inChargeId: lab.inChargeId ?? "",
                  location: lab.location ?? "",
                  capacity: lab.capacity ? String(lab.capacity) : "",
                  isActive: String(lab.isActive),
                  notes: lab.notes ?? "",
                }}
                action={updateLab.bind(null, lab.id)}
              />
              <ConfirmActionButton
                label="Delete lab"
                confirmMessage={`Delete ${lab.name}? Its equipment list and all bookings will be removed.`}
                action={deleteLab.bind(null, lab.id)}
                redirectTo="/labs"
              />
            </>
          ) : undefined
        }
      >
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem] text-muted-foreground">
          <StatusBadge status={lab.isActive ? "ACTIVE" : "INACTIVE"} label={lab.isActive ? "Open for bookings" : "Closed"} />
          <span>In-charge: {lab.inCharge ? `${lab.inCharge.firstName} ${lab.inCharge.lastName}` : "not assigned"}</span>
        </div>
        {lab.notes ? <p className="mt-2 max-w-2xl text-sm whitespace-pre-line text-muted-foreground">{lab.notes}</p> : null}
      </PageHeader>

      {/* Equipment */}
      <section className="mb-8" aria-labelledby="equipment">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="equipment" className="font-heading text-[0.9375rem] font-semibold">
            Equipment
          </h2>
          <div className="flex flex-wrap justify-end gap-2">
            {lab.equipment.length > 0 ? (
              <Button asChild variant="outline" size="sm">
                <a href={`/api/labs/export?type=equipment&labId=${lab.id}`}>Export</a>
              </Button>
            ) : null}
            {canManage ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/labs/import?type=equipment">Import</Link>
              </Button>
            ) : null}
            {canManage ? <FormDialog title="Add equipment" mode="add" addLabel="Add item" fields={equipmentFields} initial={{ quantity: "1", damagedQuantity: "0" }} action={addEquipment.bind(null, lab.id)} /> : null}
          </div>
        </div>
        {lab.equipment.length === 0 ? (
          <EmptyState icon={Wrench} title="No equipment listed" description={canManage ? "List what this lab has, and how many are damaged, so shortages are easy to spot." : "The lab's in-charge hasn't listed its equipment yet."} />
        ) : (
          <>
            <ul className="surface divide-y overflow-hidden md:hidden">
              {lab.equipment.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[0.9375rem] font-medium">{e.name}</p>
                    <p className="truncate text-[0.8125rem] text-muted-foreground">
                      {e.quantity - e.damagedQuantity} of {e.quantity} working
                      {e.damagedQuantity > 0 ? <span className="text-destructive"> · {e.damagedQuantity} damaged</span> : null}
                    </p>
                  </div>
                  {equipmentActions(e)}
                </li>
              ))}
            </ul>
            <div className="surface overflow-hidden max-md:hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Working</TableHead>
                    <TableHead className="text-right">Damaged</TableHead>
                    <TableHead>Last checked</TableHead>
                    {canManage ? <TableHead className="w-24" /> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lab.equipment.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="font-medium">
                        {e.name}
                        {e.notes ? <span className="block text-xs font-normal text-muted-foreground">{e.notes}</span> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{e.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums">{e.quantity - e.damagedQuantity}</TableCell>
                      <TableCell className={e.damagedQuantity > 0 ? "text-right font-medium text-destructive tabular-nums" : "text-right tabular-nums"}>{e.damagedQuantity}</TableCell>
                      <TableCell className="text-muted-foreground">{e.lastCheckedOn ? formatDay(e.lastCheckedOn) : "—"}</TableCell>
                      {canManage ? <TableCell>{equipmentActions(e)}</TableCell> : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </section>

      {/* Bookings */}
      <section aria-labelledby="bookings">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="bookings" className="font-heading text-[0.9375rem] font-semibold">
            Upcoming sessions
          </h2>
          {canBook ? (
            <FormDialog title={`Book ${lab.name}`} mode="add" addLabel="Book session" fields={bookingFields(sectionOptions)} initial={{ date: today.toISOString().slice(0, 10) }} action={bookLab.bind(null, lab.id)} />
          ) : null}
        </div>
        {bookingDays.size === 0 ? (
          <EmptyState icon={CalendarClock} title="Nothing booked" description={canBook ? "Book a period for a practical or class session." : "No sessions are booked in this lab."} />
        ) : (
          <div className="space-y-4">
            {[...bookingDays.entries()].map(([day, bookings]) => (
              <div key={day}>
                <p className="text-label mb-2">{day === today.toISOString().slice(0, 10) ? "Today" : formatDay(bookings[0].date)}</p>
                <ul className="surface divide-y overflow-hidden">
                  {bookings.map((b) => {
                    const by = b.bookedBy?.staff ? `${b.bookedBy.staff.firstName} ${b.bookedBy.staff.lastName}` : (b.bookedBy?.email ?? "Unknown");
                    const canCancel = b.bookedById === session.userId || canManage;
                    return (
                      <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            <span className="tabular-nums">
                              {b.startTime}–{b.endTime}
                            </span>
                            {b.section ? ` · ${b.section.class.name} ${b.section.name}` : ""}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {b.purpose} · {by}
                          </p>
                        </div>
                        {canCancel ? <RunActionButton label="Cancel" pendingLabel="Cancelling…" confirmMessage="Cancel this booking?" action={cancelBooking.bind(null, b.id)} /> : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
