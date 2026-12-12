import type { CertificateType } from "@prisma/client";

export const CERTIFICATE_LABELS: Record<CertificateType, string> = {
  TRANSFER: "Transfer Certificate",
  BONAFIDE: "Bonafide Certificate",
  CHARACTER: "Character Certificate",
};

export const CERTIFICATE_SHORT: Record<CertificateType, string> = {
  TRANSFER: "TC",
  BONAFIDE: "Bonafide",
  CHARACTER: "Character",
};

/** Serial prefix per type and year: "TC/2026/". */
export function serialPrefix(type: CertificateType, year: number) {
  const code = { TRANSFER: "TC", BONAFIDE: "BC", CHARACTER: "CC" }[type];
  return `${code}/${year}/`;
}

/** The student as they were on the day of issue, frozen into the certificate. */
export type CertificateSnapshot = {
  name: string;
  admissionNumber: string;
  classLabel: string;
  dob: string; // yyyy-mm-dd
  gender: "MALE" | "FEMALE" | "OTHER";
  admissionDate: string; // yyyy-mm-dd
  father: string | null;
  mother: string | null;
  guardian: string | null;
  academicYear: string | null;
};

export type CertificateDetails = {
  purpose?: string;
  conduct?: string;
  leavingDate?: string;
  reason?: string;
  promotion?: "PROMOTED" | "NOT_PROMOTED" | "NOT_APPLICABLE";
  feesPaidUpTo?: string;
  remarks?: string;
};

/** Picks the father, mother and (failing both) any guardian from a student's guardian links. */
export function parentsOf(guardians: { relation: string; firstName: string; lastName: string }[]) {
  const full = (g: { firstName: string; lastName: string }) => `${g.firstName} ${g.lastName}`.trim();
  const find = (re: RegExp) => guardians.find((g) => re.test(g.relation));
  const father = find(/father|dad|papa/i);
  const mother = find(/mother|mom|mum|mummy/i);
  const other = !father && !mother ? guardians[0] : undefined;
  return { father: father ? full(father) : null, mother: mother ? full(mother) : null, guardian: other ? full(other) : null };
}

export function formatCertDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

const pronouns = (g: CertificateSnapshot["gender"]) =>
  g === "FEMALE" ? { child: "daughter", subj: "She", poss: "her" } : g === "MALE" ? { child: "son", subj: "He", poss: "his" } : { child: "ward", subj: "They", poss: "their" };

function parentage(s: CertificateSnapshot) {
  const p = pronouns(s.gender);
  if (s.father && s.mother) return `${p.child} of ${s.father} and ${s.mother}`;
  if (s.father || s.mother) return `${p.child} of ${s.father ?? s.mother}`;
  if (s.guardian) return `ward of ${s.guardian}`;
  return null;
}

/** The certifying paragraph for bonafide and character certificates (TCs are a table instead). */
export function certificateBody(type: CertificateType, school: string, s: CertificateSnapshot, d: CertificateDetails) {
  const p = pronouns(s.gender);
  const who = [s.name, parentage(s)].filter(Boolean).join(", ");
  const verb = p.subj === "They" ? "are" : "is";
  const was = p.subj === "They" ? "were" : "was";
  if (type === "BONAFIDE") {
    return [
      `This is to certify that ${who}, is a bonafide student of ${school}, studying in ${s.classLabel}${s.academicYear ? ` during the academic year ${s.academicYear}` : ""}.`,
      `${p.subj} ${was} admitted on ${formatCertDate(s.admissionDate)} under admission number ${s.admissionNumber}, and ${p.poss} date of birth as per school records is ${formatCertDate(s.dob)}.`,
      `This certificate is issued on request for the purpose of ${d.purpose ?? "official use"}.`,
    ];
  }
  if (type === "CHARACTER") {
    return [
      `This is to certify that ${who}, admission number ${s.admissionNumber}, ${verb} a student of ${school} in ${s.classLabel}.`,
      `During ${p.poss} time at the school, ${p.poss} conduct and character have been ${(d.conduct ?? "good").toLowerCase()}. To the best of our knowledge, ${p.subj.toLowerCase()} ${p.subj === "They" ? "bear" : "bears"} a good moral character.`,
      `We wish ${s.gender === "FEMALE" ? "her" : s.gender === "MALE" ? "him" : "them"} every success in the future.`,
    ];
  }
  return [];
}

export const PROMOTION_LABELS = {
  PROMOTED: "Yes, qualified for promotion to the next class",
  NOT_PROMOTED: "No",
  NOT_APPLICABLE: "Not applicable (left mid-session)",
} as const;

type SnapshotSource = {
  firstName: string;
  lastName: string;
  admissionNumber: string;
  dob: Date;
  gender: CertificateSnapshot["gender"];
  admissionDate: Date;
  class: { name: string };
  section: { name: string };
  guardians: { guardian: { relation: string; firstName: string; lastName: string } }[];
};

/** Freezes a student (with class, section and guardians loaded) into a certificate snapshot. */
export function snapshotOf(student: SnapshotSource, academicYear: string | null): CertificateSnapshot {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return {
    name: `${student.firstName} ${student.lastName}`.trim(),
    admissionNumber: student.admissionNumber,
    classLabel: `${student.class.name}-${student.section.name}`,
    dob: iso(student.dob),
    gender: student.gender,
    admissionDate: iso(student.admissionDate),
    ...parentsOf(student.guardians.map((g) => g.guardian)),
    academicYear,
  };
}
