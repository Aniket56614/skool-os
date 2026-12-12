import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { isOpenStage, SOURCE_LABELS, STAGE_LABELS, STAGE_TONES } from "@/lib/admissions";
import { addEnquiryNote, admitEnquiry, deleteEnquiry, setEnquiryStage, updateEnquiry } from "@/actions/admissions";
import { PageHeader } from "@/components/shared/page-header";
import { ProfileBackLink, DetailList } from "@/components/shared/profile";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/transport/form-dialog";
import { RunActionButton } from "@/components/library/run-action-button";
import { formatDay } from "@/components/library/fields";
import { admitFields, enquiryFields, isoDay, noteFields, stageFields } from "@/components/admissions/fields";
import { ArrowRight, Baby, MessagesSquare, Phone, UserPlus, Users } from "lucide-react";
import { PhoneText } from "@/components/shared/phone-text";

export const dynamic = "force-dynamic";

export default async function EnquiryPage({ params }: PageProps<"/admissions/[id]">) {
  const session = await requirePermission("admissions.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const { id } = await params;
  const canManage = roleCan(session, "admissions.manage");
  const canAdmit = canManage && roleCan(session, "students.manage");

  const [enquiry, classes, sections] = await Promise.all([
    prisma.admissionEnquiry.findFirst({
      where: { id, schoolId },
      include: { class: { select: { name: true } }, activities: { orderBy: { createdAt: "asc" } }, student: { select: { id: true, admissionNumber: true } } },
    }),
    prisma.schoolClass.findMany({ where: { schoolId }, select: { id: true, name: true }, orderBy: { order: "asc" } }),
    prisma.section.findMany({ where: { schoolId }, select: { id: true, name: true, classId: true, class: { select: { name: true, order: true } } } }),
  ]);
  if (!enquiry) notFound();

  const name = `${enquiry.studentFirstName} ${enquiry.studentLastName}`.trim();
  const open = isOpenStage(enquiry.stage);
  const classOptions = classes.map((c) => ({ value: c.id, label: c.name }));
  const sectionOptions = sections
    .sort((a, b) => a.class.order - b.class.order || a.name.localeCompare(b.name))
    .map((s) => ({ value: s.id, label: `${s.class.name} - ${s.name}` }));
  const defaultSection = sections.find((s) => s.classId === enquiry.classId) ?? sections[0];

  const enquiryInitial = {
    studentFirstName: enquiry.studentFirstName,
    studentLastName: enquiry.studentLastName,
    classId: enquiry.classId ?? "",
    dob: isoDay(enquiry.dob),
    gender: enquiry.gender ?? "",
    previousSchool: enquiry.previousSchool ?? "",
    guardianName: enquiry.guardianName,
    guardianRelation: enquiry.guardianRelation ?? "",
    guardianPhone: enquiry.guardianPhone,
    guardianEmail: enquiry.guardianEmail ?? "",
    source: enquiry.source,
    followUpOn: isoDay(enquiry.followUpOn),
    address: enquiry.address ?? "",
    notes: enquiry.notes ?? "",
  };

  return (
    <div>
      <ProfileBackLink href="/admissions" label="All enquiries" />
      <PageHeader
        title={name}
        description={`${enquiry.enquiryNumber} · ${enquiry.class?.name ? `Applying for ${enquiry.class.name}` : "Class not set"} · Received ${formatDay(enquiry.createdAt)}`}
        icon={UserPlus}
        actions={
          enquiry.student ? (
            <Button asChild size="sm">
              <Link href={`/students/${enquiry.student.id}`}>
                Open student record <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ) : canManage ? (
            <>
              <RunActionButton label="Delete" pendingLabel="Deleting…" confirmMessage={`Delete the enquiry for ${name}? Its follow-up notes go with it.`} action={deleteEnquiry.bind(null, enquiry.id)} />
              <FormDialog title="Edit enquiry" mode="edit" triggerLabel="Edit" fields={enquiryFields(classOptions)} initial={enquiryInitial} action={updateEnquiry.bind(null, enquiry.id)} />
              <FormDialog
                title="Move to another stage"
                mode="edit"
                triggerLabel="Change stage"
                fields={stageFields}
                initial={{ stage: enquiry.stage === "ADMITTED" ? "OFFERED" : enquiry.stage, followUpOn: "", lostReason: enquiry.lostReason ?? "" }}
                action={setEnquiryStage.bind(null, enquiry.id)}
              />
              {canAdmit && enquiry.stage !== "LOST" ? (
                sectionOptions.length === 0 ? null : (
                  <FormDialog
                    title={`Admit ${name}`}
                    mode="add"
                    addLabel="Admit"
                    submitLabel="Admit student"
                    fields={admitFields(sectionOptions, enquiry.guardianEmail)}
                    initial={{
                      admissionNumber: "",
                      sectionId: defaultSection?.id ?? "",
                      admissionDate: isoDay(new Date()),
                      rollNumber: "",
                      dob: isoDay(enquiry.dob),
                      gender: enquiry.gender ?? "",
                      parentLogin: "",
                    }}
                    action={admitEnquiry.bind(null, enquiry.id)}
                  />
                )
              ) : null}
            </>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={enquiry.stage} label={STAGE_LABELS[enquiry.stage]} tone={STAGE_TONES[enquiry.stage]} />
          {open && enquiry.followUpOn ? <span className="text-sm text-muted-foreground">Next follow-up {formatDay(enquiry.followUpOn)}</span> : null}
          {enquiry.stage === "LOST" && enquiry.lostReason ? <span className="text-sm text-muted-foreground">Reason: {enquiry.lostReason}</span> : null}
          {enquiry.student ? <span className="text-sm text-muted-foreground">Admission no. {enquiry.student.admissionNumber}</span> : null}
        </div>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-4">
          <Panel icon={Baby} title="Child">
            <DetailList
              className="grid-cols-2"
              items={[
                { label: "Name", value: name },
                { label: "Applying for", value: enquiry.class?.name ?? "—" },
                { label: "Date of birth", value: enquiry.dob ? formatDay(enquiry.dob) : "—" },
                { label: "Gender", value: enquiry.gender ? { MALE: "Boy", FEMALE: "Girl", OTHER: "Other" }[enquiry.gender] : "—" },
                { label: "Current school", value: enquiry.previousSchool ?? "—", wide: true },
              ]}
            />
          </Panel>
          <Panel
            icon={Users}
            title="Parent"
            action={
              <Button asChild variant="outline" size="sm">
                <a href={`tel:${enquiry.guardianPhone}`}>
                  <Phone className="h-4 w-4" /> Call
                </a>
              </Button>
            }
          >
            <DetailList
              className="grid-cols-2"
              items={[
                { label: "Name", value: `${enquiry.guardianName}${enquiry.guardianRelation ? ` (${enquiry.guardianRelation})` : ""}` },
                { label: "Mobile", value: <PhoneText phone={enquiry.guardianPhone} /> },
                { label: "Email", value: enquiry.guardianEmail ?? "—" },
                { label: "Heard via", value: SOURCE_LABELS[enquiry.source] },
                { label: "Address", value: enquiry.address ?? "—", wide: true },
                ...(enquiry.notes ? [{ label: "Notes", value: <span className="whitespace-pre-line">{enquiry.notes}</span>, wide: true }] : []),
              ]}
            />
          </Panel>
        </div>

        <Panel
          icon={MessagesSquare}
          title="Follow-ups"
          description="Calls, visits and stage changes, oldest first"
          action={canManage && open ? <FormDialog title="Add a follow-up" mode="add" addLabel="Add" fields={noteFields} action={addEnquiryNote.bind(null, enquiry.id)} /> : undefined}
        >
          {enquiry.activities.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing logged yet. Add a note after each call or visit so anyone in the office can pick up where you left off.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-border pl-5">
              {enquiry.activities.map((a) => (
                <li key={a.id} className="relative">
                  <span aria-hidden className={`absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full ring-4 ring-card ${a.kind === "STAGE" ? "bg-primary" : "bg-border-strong"}`} />
                  <p className={a.kind === "STAGE" ? "text-sm font-medium" : "text-sm whitespace-pre-line"}>{a.body}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {a.authorName} · {a.createdAt.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </div>
  );
}
