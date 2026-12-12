/* eslint-disable @next/next/no-img-element -- school logos come from the upload CDN */
import type { CSSProperties } from "react";
import type { CertificateType } from "@prisma/client";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import {
  CERTIFICATE_LABELS,
  PROMOTION_LABELS,
  certificateBody,
  formatCertDate,
  type CertificateDetails,
  type CertificateSnapshot,
} from "@/lib/certificates";
import { ProfileBackLink } from "@/components/shared/profile";
import { PrintButton } from "@/components/fees/print-button";
import { DownloadPdfButton } from "@/components/shared/pdf-download";
import { pdfFileName } from "@/lib/pdf-file-name";
import { formatIndianPhone } from "@/lib/validations/common";

export const dynamic = "force-dynamic";

/**
 * Printed certificates use fixed paper colours, not app theme tokens, so they
 * look the same in either app theme and on any printer. Each type gets its own
 * palette so they are told apart at a glance.
 */
type Theme = { from: string; via: string; to: string; ink: string; tint: string; soft: string; gradient: string };
const theme = (from: string, via: string, to: string, ink: string, tint: string, soft: string): Theme => ({
  from,
  via,
  to,
  ink,
  tint,
  soft,
  gradient: `linear-gradient(120deg, ${from} 0%, ${via} 50%, ${to} 100%)`,
});
const THEMES: Record<CertificateType, Theme> = {
  TRANSFER: theme("#0ea5e9", "#4f46e5", "#7c3aed", "#312e81", "#eef2ff", "#c7d2fe"),
  BONAFIDE: theme("#10b981", "#0d9488", "#0284c7", "#134e4a", "#ecfdf5", "#a7f3d0"),
  CHARACTER: theme("#8b5cf6", "#c026d3", "#e11d48", "#581c87", "#faf5ff", "#e9d5ff"),
};

export default async function CertificatePrintPage({ params, searchParams }: PageProps<"/certificates/[id]">) {
  const session = await requirePermission("certificates.manage");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const { id } = await params;
  // "Download" in the certificates list lands here and starts the PDF straight away.
  const autoDownload = (await searchParams).download === "1";

  const cert = await prisma.certificate.findFirst({ where: { id, schoolId }, include: { school: true } });
  if (!cert) notFound();

  const s = cert.snapshot as unknown as CertificateSnapshot;
  const d = cert.details as unknown as CertificateDetails;
  const school = cert.school;
  const address = [school.address, school.city, school.state, school.pincode].filter(Boolean).join(", ");
  const contact = [school.phone ? `Phone: ${formatIndianPhone(school.phone)}` : null, school.email, school.website].filter(Boolean).join(" · ");
  const issued = formatCertDate(cert.issuedOn.toISOString().slice(0, 10));
  const t = THEMES[cert.type];
  const schoolInitials = school.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join("");

  const tcRows: [string, string][] = [
    ["Name of the student", s.name],
    ["Father's / guardian's name", s.father ?? s.guardian ?? "—"],
    ["Mother's name", s.mother ?? "—"],
    ["Date of birth (as per admission register)", formatCertDate(s.dob)],
    ["Admission number", s.admissionNumber],
    ["Date of admission", formatCertDate(s.admissionDate)],
    ["Class in which the student last studied", `${s.classLabel}${s.academicYear ? ` (${s.academicYear})` : ""}`],
    ["Whether qualified for promotion", d.promotion ? PROMOTION_LABELS[d.promotion] : "—"],
    ["Date of leaving the school", d.leavingDate ? formatCertDate(d.leavingDate) : "—"],
    ["Reason for leaving", d.reason ?? "—"],
    ["School fees paid up to", d.feesPaidUpTo ?? "—"],
    ["General conduct", d.conduct ?? "—"],
    ["Date of issue of certificate", issued],
  ];

  return (
    <div style={{ "--cert-accent": t.via } as CSSProperties}>
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <ProfileBackLink href="/certificates" label="All certificates" />
        <div className="flex items-center gap-2">
          <DownloadPdfButton selector="#certificate-print > article" fileName={pdfFileName(cert.serialNumber, s.name)} layout="page" autoStart={autoDownload} />
          <PrintButton />
        </div>
      </div>

      {/* Always paper-white, so the preview matches what prints. */}
      <div id="certificate-print" className="mx-auto max-w-[210mm] overflow-x-auto">
        <article
          className="relative min-w-[600px] overflow-hidden p-[6mm] text-[#1e1b4b] shadow-sm [print-color-adjust:exact] [-webkit-print-color-adjust:exact] print:min-w-0 print:p-[4mm] print:shadow-none"
          style={{ background: `linear-gradient(#fff, #fff) padding-box, ${t.gradient} border-box`, border: "3mm solid transparent" }}
        >
          {/* Corner colour washes. */}
          <div aria-hidden className="pointer-events-none absolute -top-[30mm] -left-[30mm] size-[70mm] rounded-full opacity-[0.14]" style={{ background: t.gradient }} />
          <div aria-hidden className="pointer-events-none absolute -right-[35mm] -bottom-[35mm] size-[80mm] rounded-full opacity-[0.14]" style={{ background: t.gradient }} />
          <div aria-hidden className="pointer-events-none absolute top-[24mm] -right-[12mm] size-[24mm] rounded-full opacity-[0.10]" style={{ background: t.to }} />

          <div className="relative flex min-h-[262mm] flex-col rounded-[4mm] print:min-h-[250mm] border-[0.6mm] px-[12mm] py-[9mm]" style={{ borderColor: t.soft }}>
            {/* Watermark. */}
            <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
              {school.logoUrl ? (
                <img src={school.logoUrl} alt="" className="size-[110mm] object-contain opacity-[0.05] grayscale" />
              ) : (
                <span className="font-heading text-[40mm] font-black opacity-[0.05]" style={{ color: t.via }}>
                  {schoolInitials}
                </span>
              )}
            </div>
            {cert.cancelledAt ? (
              <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
                <span className="-rotate-30 rounded-xl border-4 border-red-600/50 px-6 text-7xl font-bold tracking-widest text-red-600/40">CANCELLED</span>
              </div>
            ) : null}

            <header className="relative flex items-center gap-5">
              {school.logoUrl ? (
                <div className="shrink-0 rounded-full p-[0.8mm]" style={{ background: t.gradient }}>
                  <img src={school.logoUrl} alt="" className="size-20 rounded-full bg-white object-contain p-1.5" />
                </div>
              ) : (
                <div className="flex size-[22mm] shrink-0 items-center justify-center rounded-full font-heading text-3xl font-black text-white" style={{ background: t.gradient }}>
                  {schoolInitials}
                </div>
              )}
              <div className="flex-1 text-center">
                <p className="font-heading text-[1.75rem] leading-tight font-extrabold tracking-wide uppercase" style={{ color: t.ink }}>
                  {school.name}
                </p>
                {address ? <p className="mt-1 text-sm text-[#475569]">{address}</p> : null}
                {contact ? <p className="text-xs text-[#64748b]">{contact}</p> : null}
              </div>
              <span className="size-[22mm] shrink-0" aria-hidden />
            </header>
            <div className="relative mt-4 h-[1.2mm] rounded-full" style={{ background: t.gradient }} />

            <div className="relative mt-4 flex justify-between text-sm">
              <Chip label="Serial no." value={cert.serialNumber} theme={t} />
              <Chip label="Admission no." value={s.admissionNumber} theme={t} />
            </div>

            <div className="relative mt-7 flex items-center justify-center gap-4">
              <span className="h-[0.4mm] w-16 rounded-full" style={{ background: `linear-gradient(to right, transparent, ${t.via})` }} />
              <h1 className="rounded-full px-8 py-2.5 font-heading text-xl font-bold tracking-[0.2em] text-white uppercase" style={{ background: t.gradient }}>
                {CERTIFICATE_LABELS[cert.type]}
              </h1>
              <span className="h-[0.4mm] w-16 rounded-full" style={{ background: `linear-gradient(to left, transparent, ${t.via})` }} />
            </div>

            {cert.type === "TRANSFER" ? (
              <table className="relative mt-8 w-full border-separate border-spacing-y-1 text-[0.9rem]">
                <tbody>
                  {tcRows.map(([label, value], i) => {
                    const band = i % 2 ? undefined : t.tint;
                    return (
                      <tr key={label} className="align-middle">
                        <td className="w-10 rounded-l-md py-1.5 pl-2" style={{ background: band }}>
                          <span className="flex size-6 items-center justify-center rounded-full text-[0.7rem] font-bold text-white tabular-nums" style={{ background: t.gradient }}>
                            {i + 1}
                          </span>
                        </td>
                        <td className="w-[46%] py-1.5 pr-4 pl-2 text-[#475569]" style={{ background: band }}>
                          {label}
                        </td>
                        <td className="rounded-r-md py-1.5 pr-3 font-semibold" style={{ background: band }}>
                          {value}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="relative mt-10 space-y-5 text-justify font-serif text-[1.08rem] leading-8 text-[#1f2937]">
                {certificateBody(cert.type, school.name, s, d).map((para, i) => (
                  <p key={para} className={i === 0 ? "first-letter:float-left first-letter:mr-2 first-letter:font-heading first-letter:text-5xl first-letter:leading-[0.9] first-letter:font-black first-letter:text-(--cert-accent)" : "indent-10"}>
                    {para}
                  </p>
                ))}
              </div>
            )}

            {d.remarks ? (
              <p className="relative mt-6 rounded-r-lg border-l-4 px-4 py-2 text-[0.9rem]" style={{ borderColor: t.via, background: t.tint }}>
                <span className="font-semibold" style={{ color: t.ink }}>
                  Remarks:{" "}
                </span>
                {d.remarks}
              </p>
            ) : null}

            <div className="relative mt-auto pt-16">
              <div className="flex items-end justify-between gap-6 text-sm">
                <div className="flex items-end gap-4">
                  <Seal theme={t} />
                  <div className="pb-1">
                    <p>
                      <span className="text-[#64748b]">Date: </span>
                      <span className="font-semibold">{issued}</span>
                    </p>
                    <p>
                      <span className="text-[#64748b]">Place: </span>
                      <span className="font-semibold">{school.city ?? "—"}</span>
                    </p>
                  </div>
                </div>
                {cert.type === "TRANSFER" ? <Signature label="Class teacher" color={t.via} /> : null}
                {cert.type === "TRANSFER" ? <Signature label="Checked by" color={t.via} /> : null}
                <Signature label="Principal" sub="(Signature with seal)" color={t.via} />
              </div>
              {cert.cancelledAt ? (
                <p className="mt-6 text-center text-xs text-red-700">
                  Cancelled on {cert.cancelledAt.toLocaleDateString("en-IN")}
                  {cert.cancelReason ? `: ${cert.cancelReason}` : ""}. Not valid.
                </p>
              ) : null}
            </div>
          </div>
        </article>
      </div>

      <style>{`
        @media print {
          @page { size: A4; margin: 10mm; }
          body * { visibility: hidden; }
          #certificate-print, #certificate-print * { visibility: visible; }
          #certificate-print { position: absolute; left: 0; top: 0; width: 100%; max-width: none; overflow: visible; }
          html, body { background: #fff !important; }
        }
      `}</style>
    </div>
  );
}

function Chip({ label, value, theme }: { label: string; value: string; theme: Theme }) {
  return (
    <p className="rounded-full px-3.5 py-1" style={{ background: theme.tint }}>
      <span className="text-[#64748b]">{label} </span>
      <span className="font-bold tabular-nums" style={{ color: theme.ink }}>
        {value}
      </span>
    </p>
  );
}

/** A rosette "seal" drawn in the certificate's colours. */
function Seal({ theme }: { theme: Theme }) {
  const id = `seal-${theme.from.slice(1)}`;
  const points = Array.from({ length: 32 }, (_, i) => {
    const r = i % 2 ? 45 : 50;
    const a = (i / 32) * Math.PI * 2;
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
  return (
    <div className="relative size-[22mm] shrink-0" aria-hidden>
      <svg viewBox="0 0 100 100" className="size-full">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={theme.from} />
            <stop offset="1" stopColor={theme.to} />
          </linearGradient>
        </defs>
        <polygon points={points} fill={`url(#${id})`} />
        <circle cx="50" cy="50" r="37" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="2 2" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none text-white">
        <span className="text-[1.6rem]">★</span>
        <span className="mt-0.5 text-[0.5rem] font-bold tracking-[0.2em] uppercase">Official</span>
      </div>
    </div>
  );
}

function Signature({ label, sub, color }: { label: string; sub?: string; color: string }) {
  return (
    <div className="min-w-32 text-center">
      <div className="mb-1 h-[0.5mm] rounded-full" style={{ background: color }} />
      <p className="font-semibold">{label}</p>
      {sub ? <p className="text-xs text-[#64748b]">{sub}</p> : null}
    </div>
  );
}
