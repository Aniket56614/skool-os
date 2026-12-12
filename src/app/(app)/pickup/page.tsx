import { ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { familyStudents } from "@/lib/family";
import { PageHeader } from "@/components/shared/page-header";
import { PickupWorkspace } from "@/components/pickup/pickup-workspace";

export default async function PickupPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireUser();
  const canManage = roleCan(session, "pickup.manage");
  const canCreate = roleCan(session, "pickup.request");
  if ((!canManage && !roleCan(session, "pickup.view") && !canCreate) || !session.schoolId) redirect("/dashboard");
  const search = String((await searchParams).q ?? "").trim().slice(0, 100);
  const children = canManage ? [] : await familyStudents(session);
  const [students, passes] = await Promise.all([
    prisma.student.findMany({ where: { schoolId: session.schoolId, status: "ACTIVE", ...(!canManage ? { id: { in: children.map(child => child.id) } } : search ? { OR: [{ firstName: { contains: search, mode: "insensitive" } }, { lastName: { contains: search, mode: "insensitive" } }, { admissionNumber: { contains: search, mode: "insensitive" } }] } : {}) }, select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } }, section: { select: { name: true } } }, orderBy: { firstName: "asc" }, take: 50 }),
    prisma.pickupPass.findMany({ where: { schoolId: session.schoolId, ...(!canManage ? { studentId: { in: children.map(child => child.id) } } : {}) }, include: { student: { select: { firstName: true, lastName: true } }, issuedBy: { select: { name: true, email: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return <div><PageHeader title="Student Pickup" description="Parent authorisation, student visibility, staff verification and a recorded handover." icon={ShieldCheck} /><PickupWorkspace canManage={canManage} canCreate={canCreate} search={search} students={students.map(student => ({ id: student.id, name: `${student.firstName} ${student.lastName}`, classLabel: `${student.class.name} ${student.section.name}`, admissionNumber: student.admissionNumber }))} passes={passes.map(pass => ({ id: pass.id, studentName: `${pass.student.firstName} ${pass.student.lastName}`, collectorName: pass.collectorName, relation: pass.relation, status: pass.status, expiresAt: pass.expiresAt.toISOString(), createdAt: pass.createdAt.toISOString(), collectedAt: pass.collectedAt?.toISOString() ?? null, issuedByName: pass.issuedBy.name || pass.issuedBy.email }))} /></div>;
}
