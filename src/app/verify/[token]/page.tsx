/* eslint-disable @next/next/no-img-element -- photos and logos come from the upload CDN */
import type { Metadata } from "next";
import { BadgeCheck, ShieldAlert } from "lucide-react";
import { crossSchool, prisma } from "@/lib/db";
import { idCardStudentId, isCurrentIdCard } from "@/lib/id-card-token";
import { SkoolLogo } from "@/components/brand/skool-logo";
import { PhoneText } from "@/components/shared/phone-text";
import { formatIndianPhone } from "@/lib/validations/common";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Verify student ID", robots: { index: false, follow: false } };

const STATUS_LABEL = { ACTIVE: "Active student", INACTIVE: "Inactive", TRANSFERRED: "Transferred out", GRADUATED: "Graduated", LEFT: "Left the school" } as const;

/**
 * Public page a scanned ID card QR code opens. Shows only what is already
 * printed on the card, plus the student's current status, so anyone holding
 * the card (a gate guard, a bus driver, someone who found it) can check it.
 * Only a current card opens: once the student is promoted or leaves, the old
 * card reads as not valid and shows nothing about them.
 */
export default async function VerifyIdCardPage({ params }: PageProps<"/verify/[token]">) {
  const { token } = await params;
  const raw = decodeURIComponent(token);
  const studentId = idCardStudentId(raw);
  const found = studentId ? await loadStudent(studentId) : null;
  const student = found && isCurrentIdCard(raw, found) ? found : null;

  return (
    <div className="flex min-h-dvh flex-col px-4 py-8 sm:px-10">
      <SkoolLogo className="self-start text-lg" />
      <main className="flex flex-1 items-center justify-center py-10">
        {student ? <StudentDetails student={student} /> : <NotFound />}
      </main>
    </div>
  );
}

/** The card's signed token is the authority here, not the viewer's login — whoever scans it may be signed in to another school. */
function loadStudent(id: string) {
  return crossSchool(() => prisma.student.findUnique({
    where: { id },
    select: {
      id: true,
      classId: true,
      sectionId: true,
      firstName: true,
      lastName: true,
      admissionNumber: true,
      rollNumber: true,
      dob: true,
      bloodGroup: true,
      status: true,
      photoUrl: true,
      emergencyContactPhone: true,
      class: { select: { name: true } },
      section: { select: { name: true } },
      guardians: { where: { isPrimary: true }, select: { guardian: { select: { phone: true } } }, take: 1 },
      school: { select: { name: true, logoUrl: true, phone: true, address: true, city: true } },
    },
  }));
}

type Student = NonNullable<Awaited<ReturnType<typeof loadStudent>>>;

function StudentDetails({ student: s }: { student: Student }) {
  const name = `${s.firstName} ${s.lastName}`.trim();
  const active = s.status === "ACTIVE";
  const parentPhone = s.guardians[0]?.guardian.phone ?? s.emergencyContactPhone;
  const parentPhoneText = parentPhone ? formatIndianPhone(parentPhone) : parentPhone;
  const schoolAddress = [s.school.address, s.school.city].filter(Boolean).join(", ");
  const rows: [string, string | null][] = [
    ["Class", `${s.class.name} - ${s.section.name}`],
    ["Admission no.", s.admissionNumber],
    ["Roll no.", s.rollNumber],
    ["Date of birth", s.dob.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })],
    ["Blood group", s.bloodGroup],
    ["Parent contact", parentPhoneText],
  ];

  return (
    <div className="animate-fade-in-up w-full max-w-sm overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-3 border-b px-5 py-4">
        {s.school.logoUrl ? <img src={s.school.logoUrl} alt="" className="size-10 shrink-0 rounded-md bg-white object-contain p-0.5" /> : null}
        <div className="min-w-0">
          <p className="truncate font-semibold">{s.school.name}</p>
          <p className="text-xs text-muted-foreground">Student identity card</p>
        </div>
      </div>

      <div className="flex flex-col items-center px-5 pt-6 text-center">
        {s.photoUrl ? (
          <img src={s.photoUrl} alt="" className="h-32 w-26 rounded-lg border object-cover" />
        ) : (
          <div className="flex h-32 w-26 items-center justify-center rounded-lg border border-dashed bg-muted text-2xl font-semibold text-muted-foreground">
            {name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("")}
          </div>
        )}
        <h1 className="mt-4 text-lg font-semibold">{name}</h1>
        <p
          className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
            active ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
          }`}
        >
          {active ? <BadgeCheck className="size-3.5" /> : <ShieldAlert className="size-3.5" />}
          {STATUS_LABEL[s.status]}
        </p>
      </div>

      <dl className="mt-5 divide-y border-t text-sm">
        {rows
          .filter((r): r is [string, string] => Boolean(r[1]))
          .map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-5 py-2.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">
                {label === "Parent contact" ? <a href={`tel:${value}`} className="text-primary">{value}</a> : value}
              </dd>
            </div>
          ))}
      </dl>

      {schoolAddress || s.school.phone ? (
        <div className="border-t px-5 py-3 text-xs text-muted-foreground">
          {schoolAddress}
          {s.school.phone ? (
            <>
              {schoolAddress ? " · " : ""}
              <a href={`tel:${s.school.phone}`} className="text-primary">
                <PhoneText phone={s.school.phone} />
              </a>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function NotFound() {
  return (
    <div className="w-full max-w-sm rounded-xl border bg-card px-6 py-8 text-center">
      <ShieldAlert className="mx-auto size-8 text-amber-500" />
      <h1 className="mt-3 text-lg font-semibold">Card not valid</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        This QR code doesn&apos;t match a current ID card issued by a school on Skool OS. A card stops working when the student moves to a new class or leaves the school. Contact the school office to check it.
      </p>
    </div>
  );
}
