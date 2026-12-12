"use server";

import type { LabType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { parseImportDate, type ImportSkip } from "@/lib/import";
import { canManageLab, LAB_TYPE_LABELS } from "@/lib/labs";
import { roleCan } from "@/lib/rbac";
import { revalidatePath } from "next/cache";
import type { LibraryImportResult } from "./library-import";

export type LabImportRow = {
  row: number;
  name: string;
  type: string;
  location?: string;
  capacity?: string;
  inCharge?: string;
  status?: string;
  notes?: string;
};

export type EquipmentImportRow = {
  row: number;
  lab: string;
  item: string;
  quantity: string;
  damaged?: string;
  lastChecked?: string;
  notes?: string;
};

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const text = (v: string | undefined, max: number) => (v?.trim() ? v.trim().slice(0, max) : null);

/** "COMPUTER", "Computer", "Computer lab" → COMPUTER. */
function parseLabType(value: string): LabType | null {
  const v = lower(value).replace(/\s*lab$/, "");
  const hit = Object.entries(LAB_TYPE_LABELS).find(([key, label]) => lower(key) === v || lower(label).replace(/\s*lab$/, "") === v);
  return (hit?.[0] as LabType | undefined) ?? null;
}

function wholeNumber(value: string | undefined): number | null {
  const v = (value ?? "").trim();
  return /^\d+$/.test(v) ? Number(v) : null;
}

/**
 * Adds or updates labs (matched by name), setting each one's in-charge from
 * an employee ID. Leadership only, since it decides who runs which lab.
 */
export async function importLabs(rows: LabImportRow[]): Promise<LibraryImportResult> {
  const session = await assertPermission("labs.manage");
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const [labs, inCharges] = await Promise.all([
    prisma.lab.findMany({ where: { schoolId } }),
    prisma.staff.findMany({
      where: { schoolId, employmentStatus: "ACTIVE", user: { role: { in: ["TEACHER", "LAB_ASSISTANT"] } } },
      select: { id: true, employeeId: true },
    }),
  ]);

  const skipped: ImportSkip[] = [];
  let created = 0;
  let updated = 0;

  for (const row of rows) {
    const name = row.name?.trim();
    if (!name || name.length < 2) {
      skipped.push({ row: row.row, reason: "Lab Name is required" });
      continue;
    }
    const type = parseLabType(row.type ?? "");
    if (!type) {
      skipped.push({ row: row.row, reason: `Unknown type "${row.type}" (use Computer, Physics, Chemistry, Biology, Language or Other)` });
      continue;
    }
    const capacity = row.capacity?.trim() ? wholeNumber(row.capacity) : null;
    if (row.capacity?.trim() && (capacity === null || capacity < 1 || capacity > 500)) {
      skipped.push({ row: row.row, reason: "Seats must be a whole number from 1 to 500" });
      continue;
    }
    let inChargeId: string | null = null;
    if (row.inCharge?.trim()) {
      inChargeId = inCharges.find((s) => lower(s.employeeId) === lower(row.inCharge))?.id ?? null;
      if (!inChargeId) {
        skipped.push({ row: row.row, reason: `In-charge "${row.inCharge}" is not an active teacher or lab assistant` });
        continue;
      }
    }
    const status = lower(row.status);
    if (status && !["open", "closed", "active", "inactive", "yes", "no"].includes(status)) {
      skipped.push({ row: row.row, reason: `Status must be Open or Closed, not "${row.status}"` });
      continue;
    }

    const data = {
      name: name.slice(0, 60),
      type,
      location: text(row.location, 60),
      capacity,
      inChargeId,
      notes: text(row.notes, 300),
      isActive: !["closed", "inactive", "no"].includes(status),
    };
    const existing = labs.find((l) => lower(l.name) === lower(name));
    if (existing) {
      const after = await prisma.lab.update({ where: { id: existing.id }, data });
      await recordAudit(session, { action: "UPDATE", entityType: "Lab", entityId: existing.id, entityLabel: after.name, before: existing, after, description: "Updated by a lab import" });
      labs[labs.indexOf(existing)] = after;
      updated++;
    } else {
      const lab = await prisma.lab.create({ data: { schoolId, ...data } });
      await recordAudit(session, { action: "CREATE", entityType: "Lab", entityId: lab.id, entityLabel: lab.name, after: lab, description: "Imported from spreadsheet" });
      labs.push(lab);
      created++;
    }
  }

  if (created + updated > 0) revalidatePath("/labs");
  return { imported: created + updated, created, updated, skipped };
}

/**
 * Adds or updates equipment (matched by lab + item name). Leadership can
 * import for any lab; a lab's in-charge only for the labs they run.
 */
export async function importEquipment(rows: EquipmentImportRow[]): Promise<LibraryImportResult> {
  const session = await assertAuthenticated();
  if (!roleCan(session, "labs.manage") && !roleCan(session, "labs.manageAssigned")) {
    throw new Error("You do not have permission to do that.");
  }
  if (!session.schoolId) throw new Error("No school context.");
  const schoolId = session.schoolId;

  const [labs, items] = await Promise.all([
    prisma.lab.findMany({ where: { schoolId } }),
    prisma.labEquipment.findMany({ where: { schoolId } }),
  ]);

  const skipped: ImportSkip[] = [];
  const touched = new Set<string>();
  let created = 0;
  let updated = 0;

  for (const row of rows) {
    const lab = labs.find((l) => lower(l.name) === lower(row.lab));
    if (!lab) {
      skipped.push({ row: row.row, reason: `Lab "${row.lab}" not found (import labs first)` });
      continue;
    }
    if (!canManageLab(session, lab)) {
      skipped.push({ row: row.row, reason: `You are not the in-charge of ${lab.name}` });
      continue;
    }
    const name = row.item?.trim();
    if (!name) {
      skipped.push({ row: row.row, reason: "Item is required" });
      continue;
    }
    const quantity = wholeNumber(row.quantity);
    const damaged = row.damaged?.trim() ? wholeNumber(row.damaged) : 0;
    if (quantity === null || damaged === null) {
      skipped.push({ row: row.row, reason: "Quantity and Damaged must be whole numbers" });
      continue;
    }
    if (damaged > quantity) {
      skipped.push({ row: row.row, reason: "Damaged can't be more than Quantity" });
      continue;
    }
    const lastCheckedOn = row.lastChecked?.trim() ? parseImportDate(row.lastChecked) : null;
    if (row.lastChecked?.trim() && !lastCheckedOn) {
      skipped.push({ row: row.row, reason: "Invalid Last Checked date (use YYYY-MM-DD or DD-MM-YYYY)" });
      continue;
    }

    const data = { name: name.slice(0, 80), quantity, damagedQuantity: damaged, lastCheckedOn, notes: text(row.notes, 200) };
    const existing = items.find((e) => e.labId === lab.id && lower(e.name) === lower(name));
    const label = `${data.name} (${lab.name})`;
    if (existing) {
      const after = await prisma.labEquipment.update({ where: { id: existing.id }, data });
      await recordAudit(session, { action: "UPDATE", entityType: "LabEquipment", entityId: existing.id, entityLabel: label, before: existing, after, description: "Updated by an equipment import" });
      items[items.indexOf(existing)] = after;
      updated++;
    } else {
      const item = await prisma.labEquipment.create({ data: { schoolId, labId: lab.id, ...data } });
      await recordAudit(session, { action: "CREATE", entityType: "LabEquipment", entityId: item.id, entityLabel: label, after: item, description: "Imported from spreadsheet" });
      items.push(item);
      created++;
    }
    touched.add(lab.id);
  }

  revalidatePath("/labs");
  for (const labId of touched) revalidatePath(`/labs/${labId}`);
  return { imported: created + updated, created, updated, skipped };
}
