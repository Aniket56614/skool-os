import Link from "next/link";
import type { CertificateType, Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { CERTIFICATE_LABELS, CERTIFICATE_SHORT, type CertificateSnapshot } from "@/lib/certificates";
import { cancelCertificate, issueCertificate } from "@/actions/certificates";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { LibrarySearch } from "@/components/library/library-search";
import { formatDay } from "@/components/library/fields";
import { bonafideFields, cancelFields, characterFields, transferFields } from "@/components/certificates/fields";
import { Download, Printer, ScrollText } from "lucide-react";

export const dynamic = "force-dynamic";

const TYPES: CertificateType[] = ["TRANSFER", "BONAFIDE", "CHARACTER"];

export default async function CertificatesPage({ searchParams }: PageProps<"/certificates">) {
  const session = await requirePermission("certificates.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = TYPES.includes(sp.type as CertificateType) ? (sp.type as CertificateType) : null;
  // Arriving from a student's profile pre-fills their admission number in every issue form.
  const adm = typeof sp.adm === "string" ? sp.adm.trim() : "";
  const today = new Date().toISOString().slice(0, 10);

  const where: Prisma.CertificateWhereInput = {
    schoolId,
    ...(type ? { type } : {}),
    ...(q
      ? {
          OR: [
            { serialNumber: { contains: q, mode: "insensitive" } },
            { student: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { admissionNumber: { contains: q, mode: "insensitive" } }] } },
          ],
        }
      : {}),
  };
  const certificates = await prisma.certificate.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 });

  const base = { admissionNumber: adm, issuedOn: today, remarks: "" };
  const issue = (
    <>
      <FormDialog title="Issue a bonafide certificate" mode="edit" triggerLabel="Bonafide" submitLabel="Issue" fields={bonafideFields} initial={{ ...base, purpose: "" }} action={issueCertificate.bind(null, "BONAFIDE")} />
      <FormDialog title="Issue a character certificate" mode="edit" triggerLabel="Character" submitLabel="Issue" fields={characterFields} initial={{ ...base, conduct: "Good" }} action={issueCertificate.bind(null, "CHARACTER")} />
      <FormDialog
        title="Issue a transfer certificate"
        mode="add"
        addLabel="Transfer certificate"
        submitLabel="Issue TC"
        fields={transferFields}
        initial={{ ...base, leavingDate: today, reason: "", conduct: "Good", promotion: "PROMOTED", feesPaidUpTo: "", markTransferred: "true" }}
        action={issueCertificate.bind(null, "TRANSFER")}
      />
    </>
  );

  return (
    <div>
      <PageHeader title="Certificates" description="Issue and print transfer, bonafide and character certificates." icon={ScrollText} actions={issue} />

      {adm ? (
        <p className="mb-4 rounded-lg border bg-surface px-4 py-3 text-sm text-muted-foreground">
          Issuing for admission number <span className="font-medium text-foreground">{adm}</span>. Pick a certificate type above.
        </p>
      ) : null}

      <LibrarySearch
        placeholder="Search student, admission or serial no."
        filters={[{ key: "type", label: "Type", options: TYPES.map((t) => ({ value: t, label: CERTIFICATE_SHORT[t] })) }]}
      />

      {certificates.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={q || type ? "No matching certificates" : "No certificates issued yet"}
          description="Each certificate gets its own serial number and can be reprinted exactly as issued."
        />
      ) : (
        <div className="surface overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Serial no.</TableHead>
                <TableHead>Student</TableHead>
                <TableHead className="max-sm:hidden">Type</TableHead>
                <TableHead className="max-sm:hidden">Issued</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {certificates.map((c) => {
                const s = c.snapshot as unknown as CertificateSnapshot;
                return (
                  <TableRow key={c.id} className={c.cancelledAt ? "opacity-60" : undefined}>
                    <TableCell className="font-medium tabular-nums">
                      {c.serialNumber}
                      {c.cancelledAt ? <StatusBadge status="CANCELLED" className="ml-2" /> : null}
                      <span className="block text-xs font-normal text-muted-foreground sm:hidden">{CERTIFICATE_SHORT[c.type]} · {formatDay(c.issuedOn)}</span>
                    </TableCell>
                    <TableCell>
                      <Link href={`/students/${c.studentId}`} className="hover:underline">
                        {s.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {s.classLabel} · {s.admissionNumber}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-sm:hidden">{CERTIFICATE_LABELS[c.type]}</TableCell>
                    <TableCell className="text-muted-foreground max-sm:hidden">{formatDay(c.issuedOn)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1.5">
                        {c.cancelledAt ? null : <FormDialog title={`Cancel ${c.serialNumber}`} mode="edit" triggerLabel="Cancel" submitLabel="Mark as cancelled" fields={cancelFields} action={cancelCertificate.bind(null, c.id)} />}
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/certificates/${c.id}?download=1`} aria-label={`Download ${c.serialNumber} as PDF`}>
                            <Download className="h-4 w-4" /> <span className="max-sm:sr-only">Download</span>
                          </Link>
                        </Button>
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/certificates/${c.id}`}>
                            <Printer className="h-4 w-4" /> <span className="max-sm:sr-only">Print</span>
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {certificates.length === 100 ? <p className="mt-3 text-xs text-muted-foreground">Showing the latest 100. Search to find older certificates.</p> : null}
    </div>
  );
}
