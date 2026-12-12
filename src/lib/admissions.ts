import type { AdmissionStage, EnquirySource } from "@prisma/client";
import type { Tone } from "@/lib/tones";

/** Pipeline order. ADMITTED and LOST close an enquiry; everything before them is still open. */
export const ADMISSION_STAGES: AdmissionStage[] = ["NEW", "CONTACTED", "VISITED", "APPLIED", "OFFERED", "ADMITTED", "LOST"];
export const OPEN_STAGES: AdmissionStage[] = ["NEW", "CONTACTED", "VISITED", "APPLIED", "OFFERED"];

export const STAGE_LABELS: Record<AdmissionStage, string> = {
  NEW: "New enquiry",
  CONTACTED: "Contacted",
  VISITED: "Visited school",
  APPLIED: "Applied",
  OFFERED: "Seat offered",
  ADMITTED: "Admitted",
  LOST: "Lost",
};

export const STAGE_TONES: Record<AdmissionStage, Tone> = {
  NEW: "amber",
  CONTACTED: "blue",
  VISITED: "cyan",
  APPLIED: "violet",
  OFFERED: "blue",
  ADMITTED: "emerald",
  LOST: "neutral",
};

export const SOURCE_LABELS: Record<EnquirySource, string> = {
  WALK_IN: "Walk-in",
  PHONE: "Phone call",
  WEBSITE: "Website",
  REFERRAL: "Referral",
  SOCIAL_MEDIA: "Social media",
  NEWSPAPER: "Newspaper / flyer",
  OTHER: "Other",
};

export function isOpenStage(stage: AdmissionStage) {
  return OPEN_STAGES.includes(stage);
}

/** "PREFIX0007": the next number in a per-school series, padded to four digits. */
export function formatSerial(prefix: string, n: number) {
  return `${prefix}${String(n).padStart(4, "0")}`;
}

/** Splits "Ramesh Kumar Gupta" into a first name and the rest, for the guardian record. */
export function splitName(full: string) {
  const parts = full.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** Admitted ÷ (admitted + lost), as a whole percentage; null until something has closed. */
export function conversionRate(admitted: number, lost: number) {
  const closed = admitted + lost;
  return closed === 0 ? null : Math.round((admitted / closed) * 100);
}
