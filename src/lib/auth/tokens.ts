import { randomBytes, createHash } from "crypto";

/**
 * Password reset tokens are generated as random bytes, sent to the user as
 * the raw value, and stored in the database only as a SHA-256 hash — so a
 * database leak alone can never be used to reset someone's password.
 */
export function generateResetToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: hashResetToken(raw) };
}

export function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export const RESET_TOKEN_TTL_MINUTES = 60;
