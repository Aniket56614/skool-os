import QRCode from "qrcode";
import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { deviceReachableAppUrl } from "@/lib/app-url";
import { idCardToken } from "@/lib/id-card-token";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink } from "@/components/shared/profile";
import { EmptyState } from "@/components/shared/empty-state";
import { PrintButton } from "@/components/fees/print-button";
import { DownloadPdfButton } from "@/components/shared/pdf-download";
import { pdfFileName } from "@/lib/pdf-file-name";
import { LibrarySearch } from "@/components/library/library-search";
import { IdCardPrintStyles, StudentIdCard, type IdCardData } from "@/components/students/id-card";
import { IdCard, ImageOff } from "lucide-react";

export const dynamic = "force-dynamic";

const MAX_CARDS = 200;

/**
 * Where a scanned card leads: a public page showing the card's details, unique
 * to this student and unforgeable. Tied to their current class and section, so
 * it stops working once they're promoted.
 */
function verifyLink(student: { id: string; classId: string; sectionId: string }) {
  const path = `/verify/${idCardToken(student)}`;
  try {
    return `${deviceReachableAppUrl()}${path}`;
  } catch {
    return path;
  }
}

export default async function IdCardsPage({ searchParams }: PageProps<"/students/id-cards">) {
  const session = await requirePermission("students.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;

  const sp = await searchParams;
  const classId = typeof sp.classId === "string" ? sp.classId : "";
  const sectionId = typeof sp.sectionId === "string" ? sp.sectionId : "";
  const studentId = typeof sp.student === "string" ? sp.student : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const picked = Boolean(classId || sectionId || studentId || q);

  const where: Prisma.StudentWhereInput = {
    schoolId,
    ...(studentId ? { id: studentId } : { status: "ACTIVE" }),
    ...(classId ? { classId } : {}),
    ...(sectionId ? { sectionId } : {}),
    ...(q ? { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { admissionNumber: { contains: q, mode: "insensitive" } }] } : {}),
  };

  const [school, classes, sections, students] = await Promise.all([
    prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { name: true, logoUrl: true, phone: true, address: true, city: true, currentAcademicYear: { select: { name: true } } },
    }),
    prisma.schoolClass.findMany({ where: { schoolId }, select: { id: true, name: true }, orderBy: { order: "asc" } }),
    prisma.section.findMany({ where: { schoolId, ...(classId ? { classId } : {}) }, select: { id: true, name: true, class: { select: { name: true, order: true } } } }),
    picked
      ? prisma.student.findMany({
          where,
          include: {
            class: { select: { name: true } },
            section: { select: { name: true } },
            guardians: { where: { isPrimary: true }, include: { guardian: { select: { phone: true } } }, take: 1 },
          },
          orderBy: [{ class: { order: "asc" } }, { section: { name: "asc" } }, { rollNumber: "asc" }, { firstName: "asc" }],
          take: MAX_CARDS,
        })
      : Promise.resolve([]),
  ]);

  const cards: IdCardData[] = await Promise.all(
    students.map(async (s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`.trim(),
      classLabel: `${s.class.name} - ${s.section.name}`,
      admissionNumber: s.admissionNumber,
      rollNumber: s.rollNumber,
      dob: s.dob.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }),
      bloodGroup: s.bloodGroup,
      guardianPhone: s.guardians[0]?.guardian.phone ?? s.emergencyContactPhone ?? null,
      address: s.address,
      photoUrl: s.photoUrl,
      qrSvg: await QRCode.toString(verifyLink(s), { type: "svg", margin: 0, errorCorrectionLevel: "M" }),
    }))
  );
  const missingPhotos = cards.filter((c) => !c.photoUrl).length;
  // Downloads are named after what is on screen: the student, the section, the class or the search.
  const sectionLabel = sections.find((s) => s.id === sectionId);
  const setName =
    studentId && cards[0]
      ? pdfFileName(cards[0].name, cards[0].admissionNumber)
      : sectionLabel
        ? pdfFileName(sectionLabel.class.name, sectionLabel.name)
        : (classes.find((c) => c.id === classId)?.name ?? (q ? `search-${q}` : "students"));
  const downloadName = pdfFileName(setName, "id-cards");
  const schoolInfo = { name: school.name, logoUrl: school.logoUrl, phone: school.phone, address: [school.address, school.city].filter(Boolean).join(", ") || null, yearName: school.currentAcademicYear?.name ?? null };

  return (
    <div>
      <ProfileBackLink href={studentId ? `/students/${studentId}` : "/students"} label={studentId ? "Back to student" : "All students"} />
      <PageHeader
        icon={IdCard}
        title="Student ID Cards"
        description="CR80 size (85.6 × 54 mm), ten per A4 sheet. Print on card stock, then cut and laminate."
        actions={
          cards.length ? (
            <>
              <DownloadPdfButton selector="#id-cards-print .id-card" fileName={downloadName} layout={studentId ? "card" : "cards"} label={cards.length > 1 ? `Download all (${cards.length})` : "Download PDF"} />
              <PrintButton />
            </>
          ) : undefined
        }
        className="mb-4 md:mb-4"
      />

      {studentId ? null : (
        <div className="mb-4 print:hidden">
          <LibrarySearch
            className=""
            placeholder="Search a student by name or admission no."
            filters={[
              { key: "classId", label: "Class", options: classes.map((c) => ({ value: c.id, label: c.name })) },
              {
                key: "sectionId",
                label: "Section",
                options: sections.sort((a, b) => a.class.order - b.class.order || a.name.localeCompare(b.name)).map((s) => ({ value: s.id, label: `${s.class.name} - ${s.name}` })),
              },
            ]}
          />
        </div>
      )}

      {!picked ? (
        <EmptyState icon={IdCard} title="Pick a class to print" description="Choose a class or section above (or search for one student) to lay out their cards." />
      ) : cards.length === 0 ? (
        <EmptyState icon={IdCard} title="No active students match" description="Try another class or section." />
      ) : (
        <section className="rounded-xl border border-border bg-surface shadow-card print:rounded-none print:border-0 print:bg-transparent print:shadow-none">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-[0.8125rem] print:hidden">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 font-medium text-foreground">
              <IdCard className="size-3.5 text-muted-foreground" />
              {cards.length} card{cards.length === 1 ? "" : "s"}
            </span>
            <span className="text-muted-foreground">
              {Math.ceil(cards.length / 10)} A4 sheet{Math.ceil(cards.length / 10) === 1 ? "" : "s"}
            </span>
            {cards.length === MAX_CARDS ? <span className="text-muted-foreground">· first {MAX_CARDS} only, pick a section for the rest</span> : null}
            {missingPhotos ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber/10 px-2.5 py-0.5 text-amber sm:ml-auto">
                <ImageOff className="size-3.5" />
                {missingPhotos === cards.length ? "No photos yet" : `${missingPhotos} without a photo`} · printing initials
              </span>
            ) : null}
          </div>
          <div className="overflow-x-auto p-3 print:overflow-visible print:p-0">
            <div id="id-cards-print" className="grid grid-cols-[repeat(auto-fill,85.6mm)] justify-evenly gap-3 print:justify-start">
              {cards.map((c) => (
                <div key={c.id} data-card={c.id} className="group relative break-inside-avoid">
                  <StudentIdCard card={c} school={schoolInfo} />
                  <DownloadPdfButton
                    selector={`[data-card="${c.id}"] .id-card`}
                    fileName={pdfFileName(c.name, c.admissionNumber, "id-card")}
                    layout="card"
                    label={`Download ${c.name}'s card`}
                    iconOnly
                    variant="secondary"
                    className="absolute right-1.5 bottom-[6.5mm] size-7 rounded-md opacity-0 shadow-raised transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                  />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      <IdCardPrintStyles />
    </div>
  );
}
