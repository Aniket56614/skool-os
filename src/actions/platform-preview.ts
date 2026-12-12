"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { assertAuthenticated, PLATFORM_PREVIEW_COOKIE } from "@/lib/auth/guard";

/**
 * Lets an Owner see the platform exactly as a Support or Billing admin does
 * (sidebar, pages, buttons), to check what each role can reach. It only ever
 * removes access; ending it restores the Owner's own. Not audited: no data changes.
 */
export async function startPlatformPreview(role: "SUPPORT" | "BILLING"): Promise<{ error?: string }> {
  const session = await assertAuthenticated();
  if (session.role !== "SUPER_ADMIN" || session.impersonatorId) return { error: "Only Super Admins can preview platform roles." };
  // Read the real role, not the (possibly already previewed) session role.
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { platformRole: true } });
  if ((user?.platformRole ?? "OWNER") !== "OWNER") return { error: "Only Owners can preview other roles." };
  if (role !== "SUPPORT" && role !== "BILLING") return { error: "Unknown role." };
  (await cookies()).set(PLATFORM_PREVIEW_COOKIE, role, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 4, secure: process.env.NODE_ENV === "production" });
  redirect("/dashboard");
}

export async function endPlatformPreview(): Promise<void> {
  (await cookies()).delete(PLATFORM_PREVIEW_COOKIE);
  redirect("/platform/team");
}
