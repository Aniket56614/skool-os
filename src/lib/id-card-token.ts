import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The token printed (as a QR code) on a student's ID card: the student's id
 * plus a keyed signature. It can't be guessed or forged without AUTH_SECRET,
 * so the public verify page only ever opens for a card the school issued.
 *
 * The signature also covers the class and section printed on the card, so a
 * card stops working the day the student is promoted (or moved to another
 * section): the school prints a new one. It also stops working once the
 * student is no longer active (left, transferred, graduated).
 */
type CardHolder = { id: string; classId: string; sectionId: string };

function signature(student: CardHolder): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET is missing or too short.");
  return createHmac("sha256", secret).update(`id-card|${student.id}|${student.classId}|${student.sectionId}`).digest("base64url").slice(0, 22);
}

export function idCardToken(student: CardHolder): string {
  return `${student.id}.${signature(student)}`;
}

/** The student id a token names, or null when it's malformed. Check the card with `isCurrentIdCard` once the student is loaded. */
export function idCardStudentId(token: string): string | null {
  const dot = token.lastIndexOf(".");
  return dot > 0 ? token.slice(0, dot) : null;
}

/** True when `token` is this student's current card: issued for their present class and section, and they're still an active student. */
export function isCurrentIdCard(token: string, student: CardHolder & { status: string }): boolean {
  if (student.status !== "ACTIVE" || idCardStudentId(token) !== student.id) return false;
  const given = Buffer.from(token.slice(token.lastIndexOf(".") + 1));
  const expected = Buffer.from(signature(student));
  return given.length === expected.length && timingSafeEqual(given, expected);
}
