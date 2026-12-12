import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { passwordSchema } from "@/lib/validations/auth";

const SALT_ROUNDS = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Strength check enforced on reset/change flows for every role: at least 8
 * characters with an uppercase letter, a lowercase letter, a number and a
 * special character (see `passwordSchema`).
 */
export function isPasswordStrongEnough(password: string): boolean {
  return passwordSchema.safeParse(password).success;
}

/**
 * Generates a random, human-typeable temporary password (e.g. for a newly
 * created staff login) that the admin shares with the new user out-of-band.
 * They are required to change it on first login (`mustChangePassword`).
 */
export function generateTempPassword(): string {
  const words = ["kite", "river", "cedar", "delta", "orbit", "maple", "ridge", "coral"];
  // Capitalised so the temporary password itself meets the password rule.
  const word = words[randomBytes(1)[0] % words.length].replace(/^./, (c) => c.toUpperCase());
  // Six digits: a temporary login lives until first sign-in, so it must hold up to guessing meanwhile.
  const digits = (randomBytes(4).readUInt32BE(0) % 900_000) + 100_000;
  return `${word}${digits}!`;
}
