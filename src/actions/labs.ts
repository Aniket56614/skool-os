"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { bookingSchema, equipmentSchema, labSchema, type FormValues } from "@/lib/validations/labs";
import { canManageLab, timesOverlap } from "@/lib/labs";
import { utcDay } from "@/lib/library";
import { roleCan } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import type { ActionResult } from "./auth";

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const dateOrNull = (v: string | undefined) => (v ? new Date(`${v}T00:00:00.000Z`) : null);

function revalidateLabs(labId?: string) {
  revalidatePath("/labs");
  if (labId) revalidatePath(`/labs/${labId}`);
}

/** Roles that can be put in charge of a lab. */
const IN_CHARGE_ROLES = ["TEACHER", "LAB_ASSISTANT"] as const;

async function resolveInCharge(schoolId: string, staffId: string | undefined) {
  if (!staffId) return { inChargeId: null as string | null };
  const staff = await prisma.staff.findFirst({
    where: { id: staffId, schoolId, employmentStatus: "ACTIVE", user: { role: { in: [...IN_CHARGE_ROLES] } } },
  });
  if (!staff) return { error: "The in-charge must be an active teacher or lab assistant." };
  return { inChargeId: staff.id as string | null };
}

/**
 * Loads a lab and checks the signed-in user may change it: leadership for any
 * lab, a teacher or lab assistant only for the lab they are in charge of.
 */
async function loadManageableLab(labId: string) {
  const session = await assertAuthenticated();
  if (!roleCan(session, "labs.manage") && !roleCan(session, "labs.manageAssigned")) {
    throw new Error("You do not have permission to do that.");
  }
  if (!session.schoolId) return { error: "No school context." } as const;
  const lab = await prisma.lab.findFirst({ where: { id: labId, schoolId: session.schoolId } });
  if (!lab) return { error: "Lab not found." } as const;
  if (!canManageLab(session, lab)) return { error: "Only this lab's in-charge or school leadership can change it." } as const;
  return { session, lab, schoolId: session.schoolId } as const;
}

// ---------------------------------------------------------------------------
// Labs (leadership only)
// ---------------------------------------------------------------------------

function labData(d: ReturnType<typeof labSchema.parse>, inChargeId: string | null) {
  return {
    name: d.name,
    type: d.type,
    location: blank(d.location),
    capacity: d.capacity ? Number(d.capacity) : null,
    inChargeId,
    notes: blank(d.notes),
    isActive: d.isActive === "true",
  };
}

function duplicateName(err: unknown, message: string): ActionResult {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: message };
  throw err;
}

export async function createLab(values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("labs.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = labSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const inCharge = await resolveInCharge(session.schoolId, blank(parsed.data.inChargeId) ?? undefined);
  if ("error" in inCharge) return { error: inCharge.error };

  try {
    const lab = await prisma.lab.create({ data: { schoolId: session.schoolId, ...labData(parsed.data, inCharge.inChargeId) } });
    await recordAudit(session, { action: "CREATE", entityType: "Lab", entityId: lab.id, entityLabel: lab.name, after: lab });
  } catch (err) {
    return duplicateName(err, "A lab with this name already exists.");
  }
  revalidateLabs();
  return { success: "Lab added." };
}

export async function updateLab(labId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("labs.manage");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = labSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const existing = await prisma.lab.findFirst({ where: { id: labId, schoolId: session.schoolId } });
  if (!existing) return { error: "Lab not found." };

  const inCharge = await resolveInCharge(session.schoolId, blank(parsed.data.inChargeId) ?? undefined);
  if ("error" in inCharge) return { error: inCharge.error };

  try {
    const updated = await prisma.lab.update({ where: { id: existing.id }, data: labData(parsed.data, inCharge.inChargeId) });
    await recordAudit(session, { action: "UPDATE", entityType: "Lab", entityId: existing.id, entityLabel: updated.name, before: existing, after: updated });
  } catch (err) {
    return duplicateName(err, "A lab with this name already exists.");
  }
  revalidateLabs(existing.id);
  return { success: "Lab updated." };
}

export async function deleteLab(labId: string): Promise<ActionResult> {
  const session = await assertPermission("labs.manage");
  if (!session.schoolId) return { error: "No school context." };

  const lab = await prisma.lab.findFirst({ where: { id: labId, schoolId: session.schoolId } });
  if (!lab) return { error: "Lab not found." };

  // Equipment and bookings are removed with the lab (cascade).
  await prisma.lab.delete({ where: { id: lab.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "Lab",
    entityId: lab.id,
    entityLabel: lab.name,
    before: lab,
    description: "Its equipment list and bookings were removed with it",
  });
  revalidateLabs();
  return { success: "Lab deleted." };
}

// ---------------------------------------------------------------------------
// Equipment (leadership, or the lab's in-charge)
// ---------------------------------------------------------------------------

function equipmentData(d: ReturnType<typeof equipmentSchema.parse>) {
  return {
    name: d.name,
    quantity: d.quantity,
    damagedQuantity: d.damagedQuantity,
    lastCheckedOn: dateOrNull(d.lastCheckedOn),
    notes: blank(d.notes),
  };
}

export async function addEquipment(labId: string, values: FormValues): Promise<ActionResult> {
  const ctx = await loadManageableLab(labId);
  if ("error" in ctx) return { error: ctx.error };
  const parsed = equipmentSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  try {
    const item = await prisma.labEquipment.create({ data: { schoolId: ctx.schoolId, labId: ctx.lab.id, ...equipmentData(parsed.data) } });
    await recordAudit(ctx.session, { action: "CREATE", entityType: "LabEquipment", entityId: item.id, entityLabel: `${item.name} (${ctx.lab.name})`, after: item });
  } catch (err) {
    return duplicateName(err, "This lab already lists an item with that name. Edit its quantity instead.");
  }
  revalidateLabs(ctx.lab.id);
  return { success: "Item added." };
}

export async function updateEquipment(equipmentId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const item = session.schoolId ? await prisma.labEquipment.findFirst({ where: { id: equipmentId, schoolId: session.schoolId } }) : null;
  if (!item) return { error: "Item not found." };
  const ctx = await loadManageableLab(item.labId);
  if ("error" in ctx) return { error: ctx.error };
  const parsed = equipmentSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  try {
    const updated = await prisma.labEquipment.update({ where: { id: item.id }, data: equipmentData(parsed.data) });
    await recordAudit(ctx.session, { action: "UPDATE", entityType: "LabEquipment", entityId: item.id, entityLabel: `${updated.name} (${ctx.lab.name})`, before: item, after: updated });
  } catch (err) {
    return duplicateName(err, "This lab already lists an item with that name.");
  }
  revalidateLabs(ctx.lab.id);
  return { success: "Item updated." };
}

export async function deleteEquipment(equipmentId: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  const item = session.schoolId ? await prisma.labEquipment.findFirst({ where: { id: equipmentId, schoolId: session.schoolId } }) : null;
  if (!item) return { error: "Item not found." };
  const ctx = await loadManageableLab(item.labId);
  if ("error" in ctx) return { error: ctx.error };

  await prisma.labEquipment.delete({ where: { id: item.id } });
  await recordAudit(ctx.session, { action: "DELETE", entityType: "LabEquipment", entityId: item.id, entityLabel: `${item.name} (${ctx.lab.name})`, before: item });
  revalidateLabs(ctx.lab.id);
  return { success: "Item removed." };
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

export async function bookLab(labId: string, values: FormValues): Promise<ActionResult> {
  const session = await assertPermission("labs.book");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = bookingSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const d = parsed.data;
  const schoolId = session.schoolId;

  const lab = await prisma.lab.findFirst({ where: { id: labId, schoolId } });
  if (!lab) return { error: "Lab not found." };
  if (!lab.isActive) return { error: `${lab.name} is closed for bookings.` };

  const date = new Date(`${d.date}T00:00:00.000Z`);
  if (date < utcDay()) return { error: "You can't book a date in the past." };

  const sectionId = blank(d.sectionId);
  if (sectionId && !(await prisma.section.findFirst({ where: { id: sectionId, schoolId } }))) {
    return { error: "Selected class was not found." };
  }

  const sameDay = await prisma.labBooking.findMany({
    where: { labId: lab.id, date },
    include: { section: { include: { class: true } } },
  });
  const clash = sameDay.find((b) => timesOverlap(d.startTime, d.endTime, b.startTime, b.endTime));
  if (clash) {
    const who = clash.section ? ` for ${clash.section.class.name} ${clash.section.name}` : "";
    return { error: `${lab.name} is already booked ${clash.startTime}–${clash.endTime}${who}.` };
  }

  const booking = await prisma.labBooking.create({
    data: { schoolId, labId: lab.id, date, startTime: d.startTime, endTime: d.endTime, sectionId, purpose: d.purpose, bookedById: session.userId },
  });
  await recordAudit(session, {
    action: "CREATE",
    entityType: "LabBooking",
    entityId: booking.id,
    entityLabel: `${lab.name}, ${d.date} ${d.startTime}–${d.endTime}`,
    after: booking,
  });
  revalidateLabs(lab.id);
  return { success: "Lab booked." };
}

/** The person who booked can cancel; so can the lab's in-charge and leadership. */
export async function cancelBooking(bookingId: string): Promise<ActionResult> {
  const session = await assertAuthenticated();
  if (!roleCan(session, "labs.view")) throw new Error("You do not have permission to do that.");
  if (!session.schoolId) return { error: "No school context." };

  const booking = await prisma.labBooking.findFirst({ where: { id: bookingId, schoolId: session.schoolId }, include: { lab: true } });
  if (!booking) return { error: "Booking not found." };
  if (booking.bookedById !== session.userId && !canManageLab(session, booking.lab)) {
    return { error: "Only the person who booked, the lab's in-charge or school leadership can cancel this." };
  }

  await prisma.labBooking.delete({ where: { id: booking.id } });
  await recordAudit(session, {
    action: "DELETE",
    entityType: "LabBooking",
    entityId: booking.id,
    entityLabel: `${booking.lab.name}, ${booking.date.toISOString().slice(0, 10)} ${booking.startTime}–${booking.endTime}`,
    before: booking,
  });
  revalidateLabs(booking.labId);
  return { success: "Booking cancelled." };
}
