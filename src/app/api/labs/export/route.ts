import { NextResponse, type NextRequest } from "next/server";
import { authorizeRoute } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { LAB_TYPE_LABELS } from "@/lib/labs";
import { buildXlsx, XLSX_MIME, type XlsxCell } from "@/lib/xlsx";
import { LAB_COLUMNS, LAB_EQUIPMENT_COLUMNS, toColumnRow } from "@/lib/import-columns";

export const dynamic = "force-dynamic";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const typeLabel = (type: string) => LAB_TYPE_LABELS[type]?.replace(/ lab$/, "") ?? type;

/**
 * Lab spreadsheets in the importer's columns, so a file can be edited and
 * imported straight back. `type` is labs or equipment; `template=1` returns
 * just the header and example rows.
 */
export async function GET(request: NextRequest) {
  const auth = await authorizeRoute("labs.view", { requireSchool: true });
  if (!auth.ok) return auth.response;
  const schoolId = auth.session.schoolId;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") === "equipment" ? "equipment" : "labs";
  const template = searchParams.get("template") === "1";
  const labId = searchParams.get("labId");

  let header: string[];
  let rows: XlsxCell[][];

  if (type === "labs") {
    header = LAB_COLUMNS.map((c) => c.label);
    if (template) {
      rows = [
        toColumnRow(LAB_COLUMNS, { name: "Computer Lab", type: "Computer", location: "Block A, 1st floor", capacity: 30, inCharge: "EMP014", status: "Open", notes: "" }),
        toColumnRow(LAB_COLUMNS, { name: "Biology Lab", type: "Biology", location: "Block B, 1st floor", capacity: 24, inCharge: "", status: "Open", notes: "Wear gloves when handling specimens" }),
      ];
    } else {
      const labs = await prisma.lab.findMany({ where: { schoolId }, include: { inCharge: { select: { employeeId: true } } }, orderBy: { name: "asc" } });
      rows = labs.map((l) =>
        toColumnRow(LAB_COLUMNS, {
          name: l.name,
          type: typeLabel(l.type),
          location: l.location,
          capacity: l.capacity,
          inCharge: l.inCharge?.employeeId,
          status: l.isActive ? "Open" : "Closed",
          notes: l.notes,
        })
      );
    }
  } else {
    header = LAB_EQUIPMENT_COLUMNS.map((c) => c.label);
    if (template) {
      rows = [
        toColumnRow(LAB_EQUIPMENT_COLUMNS, { lab: "Computer Lab", item: "Desktop computer", quantity: 30, damaged: 2, lastChecked: iso(new Date()), notes: "" }),
        toColumnRow(LAB_EQUIPMENT_COLUMNS, { lab: "Biology Lab", item: "Compound microscope", quantity: 15, damaged: 0, lastChecked: "", notes: "" }),
      ];
    } else {
      const items = await prisma.labEquipment.findMany({
        where: { schoolId, ...(labId ? { labId } : {}) },
        include: { lab: { select: { name: true } } },
        orderBy: [{ lab: { name: "asc" } }, { name: "asc" }],
      });
      rows = items.map((e) =>
        toColumnRow(LAB_EQUIPMENT_COLUMNS, {
          lab: e.lab.name,
          item: e.name,
          quantity: e.quantity,
          damaged: e.damagedQuantity,
          lastChecked: e.lastCheckedOn ? iso(e.lastCheckedOn) : "",
          notes: e.notes,
        })
      );
    }
  }

  const name = type === "labs" ? "Labs" : "Equipment";
  const filename = template ? `lab-${type}-import-template.xlsx` : `lab-${type}-${iso(new Date())}.xlsx`;
  return new NextResponse(buildXlsx({ name, header, rows }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
