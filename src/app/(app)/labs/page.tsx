import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { LAB_TYPE_LABELS } from "@/lib/labs";
import { utcDay } from "@/lib/library";
import { createLab } from "@/actions/labs";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { FormDialog } from "@/components/transport/form-dialog";
import { labFields } from "@/components/labs/fields";
import { Button } from "@/components/ui/button";
import { ChevronRight, Download, FlaskConical, Upload } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function LabsPage() {
  const session = await requirePermission("labs.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canCreate = roleCan(session, "labs.manage");
  // In-charges can import equipment for the labs they run.
  const canImport = canCreate || roleCan(session, "labs.manageAssigned");
  const today = utcDay();

  const [labs, inChargeStaff] = await Promise.all([
    prisma.lab.findMany({
      where: { schoolId },
      include: {
        inCharge: { select: { firstName: true, lastName: true } },
        equipment: { select: { quantity: true, damagedQuantity: true } },
        bookings: { where: { date: today }, select: { startTime: true, endTime: true }, orderBy: { startTime: "asc" } },
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    }),
    canCreate
      ? prisma.staff.findMany({
          where: { schoolId, employmentStatus: "ACTIVE", user: { role: { in: ["TEACHER", "LAB_ASSISTANT"] } } },
          select: { id: true, firstName: true, lastName: true, designation: true },
          orderBy: { firstName: "asc" },
        })
      : Promise.resolve([]),
  ]);
  const inChargeOptions = inChargeStaff.map((s) => ({ value: s.id, label: `${s.firstName} ${s.lastName} (${s.designation})` }));

  // The labs this person runs come first, so an in-charge lands on their own lab.
  const sorted = [...labs].sort((a, b) => Number(b.inChargeId === session.staffId && !!session.staffId) - Number(a.inChargeId === session.staffId && !!session.staffId));

  return (
    <div>
      <PageHeader
        title="Labs"
        description="Computer and science labs: equipment and session bookings."
        icon={FlaskConical}
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline" size="sm">
                <Link href={canCreate ? "/labs/import" : "/labs/import?type=equipment"}>
                  <Upload className="h-4 w-4" /> Import
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <a href="/api/labs/export?type=labs">
                <Download className="h-4 w-4" /> Export labs
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href="/api/labs/export?type=equipment">
                <Download className="h-4 w-4" /> Export equipment
              </a>
            </Button>
            {canCreate ? <FormDialog title="Add lab" mode="add" addLabel="Add lab" fields={labFields(inChargeOptions)} initial={{ type: "COMPUTER", isActive: "true" }} action={createLab} /> : null}
          </>
        }
      />

      {labs.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title="No labs yet"
          description={canCreate ? "Add each lab and choose its in-charge, who can then manage its equipment and bookings." : "Labs added by the school office will appear here."}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sorted.map((lab) => {
            const items = lab.equipment.reduce((s, e) => s + e.quantity, 0);
            const damaged = lab.equipment.reduce((s, e) => s + e.damagedQuantity, 0);
            const mine = !!session.staffId && lab.inChargeId === session.staffId;
            return (
              <Link
                key={lab.id}
                href={`/labs/${lab.id}`}
                className="surface group flex flex-col gap-3 p-4 transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{lab.name}</p>
                    <p className="truncate text-[0.8125rem] text-muted-foreground">
                      {LAB_TYPE_LABELS[lab.type]}
                      {lab.location ? ` · ${lab.location}` : ""}
                    </p>
                  </div>
                  {!lab.isActive ? (
                    <StatusBadge status="INACTIVE" label="Closed" />
                  ) : mine ? (
                    <StatusBadge status="IN_PROGRESS" label="You're in charge" />
                  ) : null}
                </div>
                <dl className="grid grid-cols-3 gap-2 text-[0.8125rem]">
                  <div>
                    <dt className="text-muted-foreground">Equipment</dt>
                    <dd className="font-medium tabular-nums">{items}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Damaged</dt>
                    <dd className={damaged > 0 ? "font-medium text-destructive tabular-nums" : "font-medium tabular-nums"}>{damaged}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Today</dt>
                    <dd className="font-medium tabular-nums">{lab.bookings.length === 0 ? "Free" : `${lab.bookings.length} booked`}</dd>
                  </div>
                </dl>
                <div className="flex items-center justify-between gap-2 border-t pt-3 text-[0.8125rem]">
                  <span className="truncate text-muted-foreground">
                    In-charge: {lab.inCharge ? `${lab.inCharge.firstName} ${lab.inCharge.lastName}` : "not assigned"}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-subtle-foreground transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
