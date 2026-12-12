"use server";

import { createHmac, randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import type { SessionPayload } from "@/lib/auth/session";
import { roleCan } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { consumeRateLimit } from "@/lib/rate-limit";
import { familyStudents } from "@/lib/family";
import { notifyGuardiansOfStudents, notifyUsers } from "@/lib/notifications";
import { pickupRequestSchema, pickupCodeSchema, PICKUP_VALIDITY_MINUTES } from "@/lib/pickup";
import type { ActionResult } from "./auth";

function hashCode(schoolId: string, code: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("Session signing is not configured.");
  return createHmac("sha256", secret).update(`${schoolId}:${code}`).digest("hex");
}
async function canAuthorise(session: SessionPayload, studentId: string) {
  if (roleCan(session, "pickup.manage")) return true;
  if (!roleCan(session, "pickup.request")) return false;
  return (await familyStudents(session)).some(s => s.id === studentId);
}
export async function createPickupPass(input: unknown): Promise<ActionResult & { code?: string; expiresAt?: string }> {
  const session = await assertAuthenticated();
  const parsed = pickupRequestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!session.schoolId || !await canAuthorise(session, parsed.data.studentId)) return { error: "You may only authorise pickup for your own linked children." };
  if (roleCan(session, "pickup.manage") && parsed.data.authorisationNote.length < 5) return { error: "Record how the guardian authorised this office-issued pass." };
  const student = await prisma.student.findFirst({ where: { id: parsed.data.studentId, schoolId: session.schoolId, status: "ACTIVE" }, select: { id: true, firstName: true, lastName: true } });
  if (!student) return { error: "Student unavailable." };
  if (!(await consumeRateLimit(`pickup:issue:${session.userId}`, 10, 60)).ok) return { error: "Too many pass requests. Please wait a minute." };
  const code = String(randomInt(10_000_000, 100_000_000));
  const expiresAt = new Date(Date.now() + PICKUP_VALIDITY_MINUTES * 60_000);
  let passId: string;
  try {
    passId = await prisma.$transaction(async tx => {
      await tx.pickupPass.updateMany({ where: { schoolId: session.schoolId!, studentId: student.id, status: "PENDING" }, data: { status: "REVOKED" } });
      const pass = await tx.pickupPass.create({ data: { ...parsed.data, authorisationNote: parsed.data.authorisationNote || null, schoolId: session.schoolId!, issuedById: session.userId, codeHash: hashCode(session.schoolId!, code), expiresAt } });
      await recordAudit(session, { action: "CREATE", entityType: "PickupPass", entityId: pass.id, entityLabel: `${student.firstName} ${student.lastName}`, description: `Authorised ${pass.collectorName} (${pass.relation}); expires ${expiresAt.toISOString()}.` }, tx);
      return pass.id;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) return { error: "Another pass was created at the same time. Please try again." };
    throw error;
  }
  if (session.role === "PARENT") {
    const managers = await prisma.user.findMany({
      where: {
        schoolId: session.schoolId,
        isActive: true,
        role: { in: ["SCHOOL_ADMIN", "PRINCIPAL", "VICE_PRINCIPAL", "HR_ADMIN"] },
      },
      select: { id: true },
    });
    await notifyUsers({
      schoolId: session.schoolId,
      category: "ALERT",
      title: `Pickup requested: ${student.firstName} ${student.lastName}`,
      body: `${session.name || "A parent"} authorised ${parsed.data.collectorName} (${parsed.data.relation}) to collect the student. Verify the one-time pass before handover; it expires at ${expiresAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}.`,
      userIds: managers.map(manager => manager.id),
      relatedEntityType: "PickupPass",
      relatedEntityId: passId,
      createdById: session.userId,
      event: null,
    });
  }
  revalidatePath("/pickup");
  return { success: "Pickup authorised. Share this one-time code with the collector. Any earlier pass was revoked.", code, expiresAt: expiresAt.toISOString() };
}

export async function revokePickupPass(id: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!session.schoolId) return { error: "No school context." };
  const pass = await prisma.pickupPass.findFirst({ where: { id, schoolId: session.schoolId } });
  if (!pass || !await canAuthorise(session, pass.studentId)) return { error: "Pass unavailable." };
  await prisma.$transaction(async tx => {
    const result = await tx.pickupPass.updateMany({ where: { id, schoolId: session.schoolId!, status: "PENDING" }, data: { status: "REVOKED" } });
    if (result.count) await recordAudit(session, { action: "UPDATE", entityType: "PickupPass", entityId: id, description: "Pickup authorisation revoked." }, tx);
  });
  revalidatePath("/pickup");
  return { success: "Pass revoked if it was still pending." };
}

export async function verifyPickupPass(code: string) {
  const session = await assertPermission("pickup.manage");
  const parsed = pickupCodeSchema.safeParse(code);
  if (!parsed.success || !session.schoolId) return { error: "Enter an 8-digit pickup code." };
  if (!(await consumeRateLimit(`pickup:verify:${session.userId}`, 10, 60)).ok) return { error: "Too many verification attempts. Please wait a minute." };
  const pass = await prisma.pickupPass.findFirst({ where: { schoolId: session.schoolId, codeHash: hashCode(session.schoolId, parsed.data), status: "PENDING", expiresAt: { gt: new Date() }, student: { status: "ACTIVE" } }, select: { id: true, collectorName: true, relation: true, expiresAt: true, student: { select: { firstName: true, lastName: true, admissionNumber: true, photoUrl: true, class: { select: { name: true } }, section: { select: { name: true } } } } } });
  if (!pass) return { error: "Pass is invalid, expired, revoked or already used. Do not release the student." };
  return { pass: { id: pass.id, collectorName: pass.collectorName, relation: pass.relation, expiresAt: pass.expiresAt.toISOString(), studentName: `${pass.student.firstName} ${pass.student.lastName}`, admissionNumber: pass.student.admissionNumber, classLabel: `${pass.student.class.name} ${pass.student.section.name}` } };
}

export async function confirmPickup(code: string, identityConfirmed: boolean): Promise<ActionResult> {
  const session = await assertPermission("pickup.manage");
  if (identityConfirmed !== true) return { error: "Check the collector's identity against the authorisation before handover." };
  const checked = await verifyPickupPass(code);
  if (checked.error || !checked.pass || !session.schoolId) return { error: checked.error ?? "Pass unavailable." };
  const collectedAt = new Date();
  const result = await prisma.$transaction(async tx => {
    const updated = await tx.pickupPass.updateMany({ where: { id: checked.pass!.id, schoolId: session.schoolId!, status: "PENDING", expiresAt: { gt: collectedAt }, student: { status: "ACTIVE" } }, data: { status: "COLLECTED", collectedAt, collectedById: session.userId } });
    if (!updated.count) return null;
    const pass = await tx.pickupPass.findFirstOrThrow({ where: { id: checked.pass!.id, schoolId: session.schoolId! } });
    await recordAudit(session, { action: "UPDATE", entityType: "PickupPass", entityId: pass.id, entityLabel: checked.pass!.studentName, description: `Identity checked and student handed to ${pass.collectorName} (${pass.relation}).` }, tx);
    return pass;
  });
  if (!result) return { error: "Pass was used, revoked or expired during verification. Handover was not recorded." };
  try {
    await notifyGuardiansOfStudents({ schoolId: session.schoolId, studentIds: [result.studentId], category: "GENERAL", title: "Student collected", body: `${checked.pass.studentName} was collected by ${result.collectorName} (${result.relation}). Handover recorded by school staff.`, relatedEntityType: "PickupPass", relatedEntityId: result.id, createdById: session.userId, event: "pickup", localization: { key: "pickup", params: { studentName: checked.pass.studentName, collectorName: result.collectorName, date: collectedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) } } });
  } catch (error) { console.error("[pickup] Handover saved; parent notification failed", error); }
  revalidatePath("/pickup");
  return { success: "Handover recorded. The pass is now used and cannot be accepted again." };
}
