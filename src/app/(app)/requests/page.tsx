import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { familyStudents } from "@/lib/family";
import { CERTIFICATE_LABELS } from "@/lib/certificates";
import { longDay } from "@/lib/school-day";
import { raiseCertificateRequest, raiseConcessionRequest, withdrawRequest } from "@/actions/requests";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { FormDialog } from "@/components/transport/form-dialog";
import { RunActionButton } from "@/components/library/run-action-button";
import { FileQuestion, HandCoins, ScrollText } from "lucide-react";

export default async function RequestsPage() {
  const session = await requirePermission("requests.raise");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const children = await familyStudents(session);
  const [certs, concessions, offered] = await Promise.all([
    prisma.certificateRequest.findMany({ where: { schoolId, requestedById: session.userId }, include: { student: true }, orderBy: { createdAt: "desc" } }),
    prisma.concessionRequest.findMany({ where: { schoolId, requestedById: session.userId }, include: { student: true, concession: true }, orderBy: { createdAt: "desc" } }),
    prisma.feeConcession.findMany({ where: { schoolId, isActive: true }, orderBy: { name: "asc" } }),
  ]);
  const childOptions = children.map((c) => ({ value: c.id, label: `${c.firstName} ${c.lastName} (${c.className}-${c.sectionName})` }));
  const first = children[0]?.id ?? "";

  const items = [
    ...certs.map((c) => ({
      id: c.id,
      kind: "certificate" as const,
      title: `${CERTIFICATE_LABELS[c.type]} · ${c.student.firstName}`,
      detail: `For: ${c.purpose}`,
      status: c.status,
      comment: c.reviewComment,
      createdAt: c.createdAt,
      done: c.status === "APPROVED" ? (c.type === "TRANSFER" ? "The office is preparing the TC." : "Ready to collect from the school office.") : null,
    })),
    ...concessions.map((c) => ({
      id: c.id,
      kind: "concession" as const,
      title: `${c.concession.name} · ${c.student.firstName}`,
      detail: c.reason,
      status: c.status,
      comment: c.reviewComment,
      createdAt: c.createdAt,
      done: c.status === "APPROVED" ? "Applied to the fees. See the Fees page for the new amount." : null,
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return (
    <div>
      <PageHeader
        icon={FileQuestion}
        title="Requests"
        description="Ask the school office for a certificate or a fee concession, and see what they decided."
        actions={
          children.length ? (
            <>
              {offered.length ? (
                <FormDialog
                  title="Ask for a fee concession"
                  mode="edit"
                  triggerLabel="Fee concession"
                  submitLabel="Send request"
                  fields={[
                    { name: "studentId", label: "Child", type: "select", required: true, options: childOptions },
                    { name: "concessionId", label: "Concession", type: "select", required: true, options: offered.map((o) => ({ value: o.id, label: o.description ? `${o.name} (${o.description})` : o.name })) },
                    { name: "reason", label: "Why are you asking?", type: "textarea", required: true, placeholder: "e.g. Sibling studying in Class 3, or a change in family income" },
                  ]}
                  initial={{ studentId: first, concessionId: offered[0].id }}
                  action={raiseConcessionRequest}
                />
              ) : null}
              <FormDialog
                title="Ask for a certificate"
                mode="add"
                addLabel="Certificate"
                submitLabel="Send request"
                fields={[
                  { name: "studentId", label: "Child", type: "select", required: true, options: childOptions },
                  {
                    name: "type",
                    label: "Certificate",
                    type: "select",
                    required: true,
                    options: [
                      { value: "BONAFIDE", label: "Bonafide (proof of studying here)" },
                      { value: "CHARACTER", label: "Character certificate" },
                      { value: "TRANSFER", label: "Transfer certificate (TC)" },
                    ],
                  },
                  { name: "purpose", label: "What is it for?", type: "text", required: true, placeholder: "e.g. Passport, bank account, scholarship, new school" },
                ]}
                initial={{ studentId: first, type: "BONAFIDE" }}
                action={raiseCertificateRequest}
              />
            </>
          ) : null
        }
      />
      {children.length === 0 ? (
        <EmptyState icon={FileQuestion} title="No children linked" description="Contact the school office if this looks wrong." />
      ) : items.length === 0 ? (
        <EmptyState icon={FileQuestion} title="No requests yet" description="Need a bonafide certificate for a passport, or a sibling concession? Ask here instead of visiting the office." />
      ) : (
        <ul className="surface divide-y">
          {items.map((i) => (
            <li key={`${i.kind}:${i.id}`} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5">
              <div className="flex min-w-0 gap-3">
                <div className="mt-0.5 hidden size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground sm:flex">
                  {i.kind === "certificate" ? <ScrollText className="h-4 w-4" /> : <HandCoins className="h-4 w-4" />}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-foreground">
                    {i.title} <StatusBadge status={i.status} label={i.status === "PENDING" ? "Waiting" : i.status === "APPROVED" ? "Approved" : "Declined"} className="ml-1" />
                  </p>
                  <p className="text-sm text-muted-foreground">{i.detail}</p>
                  <p className="text-xs text-subtle-foreground">Asked on {longDay(i.createdAt)}</p>
                  {i.done ? <p className="text-sm text-emerald">{i.done}</p> : null}
                  {i.comment ? <p className="text-sm text-foreground">School: “{i.comment}”</p> : null}
                </div>
              </div>
              {i.status === "PENDING" ? <RunActionButton label="Withdraw" action={withdrawRequest.bind(null, i.kind, i.id)} confirmMessage="Withdraw this request?" /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
