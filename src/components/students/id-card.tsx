/* eslint-disable @next/next/no-img-element -- photos and logos come from the upload CDN */

import { formatIndianPhone } from "@/lib/validations/common";

export type IdCardData = {
  id: string;
  name: string;
  classLabel: string;
  admissionNumber: string;
  rollNumber: string | null;
  dob: string;
  bloodGroup: string | null;
  guardianPhone: string | null;
  address: string | null;
  photoUrl: string | null;
  /** Server-rendered QR code markup (from the `qrcode` package, never user input). */
  qrSvg: string;
};

export type IdCardSchool = { name: string; logoUrl: string | null; phone: string | null; address: string | null; yearName: string | null };

/**
 * Printed cards are fixed paper colours, not app theme tokens: they must look
 * the same in light or dark mode and on any printer.
 */
const ink = {
  from: "#0ea5e9", // sky
  via: "#6366f1", // indigo
  to: "#a855f7", // violet
  label: "#6366f1",
  tint: "#eef2ff",
};
const gradient = `linear-gradient(115deg, ${ink.from} 0%, ${ink.via} 55%, ${ink.to} 100%)`;

/**
 * One CR80-size (85.6 × 54 mm) student ID card. Drawn in fixed millimetres so it
 * prints true to size; colours are forced on with print-color-adjust.
 */
export function StudentIdCard({ card, school }: { card: IdCardData; school: IdCardSchool }) {
  const initials = card.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <article
      className="id-card relative flex h-[54mm] w-[85.6mm] shrink-0 flex-col overflow-hidden rounded-[3mm] bg-white text-[#1e1b4b] shadow-[0_1px_3px_rgba(30,27,75,0.15)] ring-1 ring-[#c7d2fe] [print-color-adjust:exact] [-webkit-print-color-adjust:exact] print:shadow-none"
    >
      {/* Soft colour washes behind the body. */}
      <div aria-hidden className="pointer-events-none absolute -right-[10mm] -bottom-[14mm] size-[34mm] rounded-full opacity-[0.12]" style={{ background: gradient }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-[8mm] left-[18mm] size-[16mm] rounded-full opacity-[0.08]" style={{ background: ink.from }} />

      <header className="relative h-[13mm] shrink-0 text-white" style={{ background: gradient }}>
        <div aria-hidden className="absolute -top-[6mm] right-[8mm] size-[14mm] rounded-full bg-white/10" />
        <div aria-hidden className="absolute -top-[3mm] right-[2mm] size-[8mm] rounded-full bg-white/10" />
        <div className="relative flex h-[10.5mm] items-center gap-[2mm] px-[3mm]">
          {school.logoUrl ? (
            <img src={school.logoUrl} alt="" className="size-[7.5mm] shrink-0 rounded-full bg-white object-contain p-[0.5mm] ring-[0.4mm] ring-white/60" />
          ) : null}
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-heading text-[3.1mm] font-extrabold tracking-wide uppercase">{school.name}</p>
            <p className="mt-[0.3mm] flex items-center gap-[1mm] text-[1.8mm] font-medium">
              <span className="rounded-full bg-white/25 px-[1.4mm] py-[0.2mm] tracking-[0.15em] uppercase">Student ID</span>
              {school.yearName ? <span className="opacity-90">{school.yearName}</span> : null}
            </p>
          </div>
        </div>
        {/* Curved bottom edge. */}
        <svg aria-hidden viewBox="0 0 100 10" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[3mm] w-full">
          <path d="M0 10 L0 6 Q 30 0 60 4 T 100 2 L100 10 Z" fill="#fff" />
        </svg>
      </header>

      <div className="relative flex min-h-0 flex-1 gap-[2.5mm] px-[3mm] pt-[0.8mm]">
        <div className="shrink-0 rounded-[2mm] p-[0.6mm]" style={{ background: gradient }}>
          {card.photoUrl ? (
            <img src={card.photoUrl} alt="" className="h-[26mm] w-[20mm] rounded-[1.5mm] bg-white object-cover" />
          ) : (
            <div className="flex h-[26mm] w-[20mm] items-center justify-center rounded-[1.5mm] font-heading text-[7mm] font-bold" style={{ background: ink.tint, color: ink.via }}>
              {initials}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 text-[2.2mm] leading-[3.1mm]">
          <p className="truncate font-heading text-[3.4mm] leading-[4.2mm] font-extrabold">{card.name}</p>
          <p className="mb-[0.8mm] flex flex-wrap items-center gap-[0.8mm]">
            <span className="rounded-full px-[1.6mm] py-[0.1mm] text-[1.9mm] font-semibold text-white" style={{ background: gradient }}>
              {card.classLabel}
            </span>
            {card.bloodGroup ? (
              <span className="rounded-full bg-[#fee2e2] px-[1.4mm] py-[0.1mm] text-[1.9mm] font-bold text-[#dc2626]">🩸 {card.bloodGroup}</span>
            ) : null}
          </p>
          <Row label="Adm. no." value={card.admissionNumber} />
          {card.rollNumber ? <Row label="Roll no." value={card.rollNumber} /> : null}
          <Row label="DOB" value={card.dob} />
          {card.guardianPhone ? <Row label="Parent" value={formatIndianPhone(card.guardianPhone)} /> : null}
        </div>

        <div className="flex shrink-0 flex-col items-center pt-[0.5mm]">
          <div className="rounded-[1.5mm] bg-white p-[1mm] ring-[0.3mm] ring-[#c7d2fe]">
            <div className="size-[15mm] [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: card.qrSvg }} />
          </div>
          <p className="mt-[0.8mm] text-[1.6mm] font-semibold tracking-wider uppercase" style={{ color: ink.label }}>
            Scan to verify
          </p>
        </div>
      </div>

      <footer className="relative mt-auto flex h-[5mm] shrink-0 items-center justify-between gap-[2mm] px-[3mm] text-[1.7mm] font-medium text-white" style={{ background: gradient }}>
        <span className="truncate">{school.address ?? ""}</span>
        <span className="shrink-0">{school.phone ? `☎ ${formatIndianPhone(school.phone)}` : ""}</span>
      </footer>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex items-baseline gap-[1mm]">
      <span className="w-[10mm] shrink-0 text-[1.8mm] font-semibold tracking-wide uppercase" style={{ color: ink.label }}>
        {label}
      </span>
      <span className="truncate font-semibold">{value}</span>
    </p>
  );
}

export function IdCardPrintStyles() {
  return (
    <style>{`
      @media print {
        /* Ten cards per A4: 5 rows × 54mm + 4 × 3mm gaps = 282mm, inside 297 − 2 × 6mm. */
        @page { size: A4; margin: 6mm 10mm; }
        body * { visibility: hidden; }
        #id-cards-print, #id-cards-print * { visibility: visible; }
        #id-cards-print { position: absolute; left: 0; top: 0; grid-template-columns: repeat(2, 85.6mm) !important; gap: 3mm !important; }
        html, body { background: #fff !important; }
        .id-card { break-inside: avoid; }
      }
    `}</style>
  );
}
