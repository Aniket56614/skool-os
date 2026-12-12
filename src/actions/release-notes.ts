"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { unseenReleaseNotes } from "@/lib/release-notes";

type Result = { error?: string; success?: string };

const noteSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(100),
  body: z.string().trim().min(5, "Say what's new").max(1500),
  audience: z.enum(["EVERYONE", "STAFF", "ADMINS"]),
});
export type ReleaseNoteInput = z.infer<typeof noteSchema>;

/** Publishes a "What's new" note: school users see it once, the next time they open the app. */
export async function publishReleaseNote(input: ReleaseNoteInput): Promise<Result> {
  const session = await assertPermission("platform.announce");
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid note." };
  const note = await prisma.releaseNote.create({ data: { ...parsed.data, createdByName: session.name || session.email } });
  await recordAudit(session, { action: "CREATE", entityType: "ReleaseNote", entityId: note.id, entityLabel: note.title, after: note, schoolId: null });
  revalidatePath("/platform/announcements");
  return { success: "Published. School users see it next time they open the app." };
}

/** Fixes a published note. Users who already dismissed it aren't shown it again. */
export async function updateReleaseNote(id: string, input: ReleaseNoteInput): Promise<Result> {
  const session = await assertPermission("platform.announce");
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid note." };
  const note = await prisma.releaseNote.findUnique({ where: { id } });
  if (!note) return { error: "Note not found." };
  const updated = await prisma.releaseNote.update({ where: { id }, data: parsed.data });
  await recordAudit(session, { action: "UPDATE", entityType: "ReleaseNote", entityId: id, entityLabel: updated.title, before: note, after: updated, schoolId: null });
  revalidatePath("/platform/announcements");
  return { success: "Note updated." };
}

export async function deleteReleaseNote(id: string): Promise<Result> {
  const session = await assertPermission("platform.announce");
  const note = await prisma.releaseNote.findUnique({ where: { id } });
  if (!note) return { error: "Note not found." };
  await prisma.releaseNote.delete({ where: { id } });
  await recordAudit(session, { action: "DELETE", entityType: "ReleaseNote", entityId: id, entityLabel: note.title, before: note, schoolId: null });
  revalidatePath("/platform/announcements");
  return { success: "Note removed. Anyone who hasn't seen it yet won't." };
}

/** The signed-in user has read the "What's new" panel: don't show these notes again. Not audited. */
export async function dismissReleaseNotes(): Promise<void> {
  const session = await assertAuthenticated();
  // Never during a support or View As session: that's the Super Admin, not the school user.
  if (session.impersonatorId) return;
  const now = new Date();
  await prisma.user.update({ where: { id: session.userId }, data: { lastSeenReleaseAt: now } });
  await rememberSeen(now.toISOString());
}

/**
 * The layout checks the database for unseen notes only when a note is newer
 * than this cookie, so most page loads cost no extra query.
 */
export async function rememberSeen(iso: string): Promise<void> {
  if (Number.isNaN(Date.parse(iso))) return;
  (await cookies()).set("release-seen", iso, { path: "/", maxAge: 60 * 60 * 24 * 180, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
}

export type WhatsNewNote = { id: string; title: string; body: string; date: string };

/** For the "What's new" panel, fetched after the page has loaded. Empty for Super Admins and support sessions. */
export async function whatsNew(): Promise<WhatsNewNote[]> {
  const session = await assertAuthenticated();
  if (!session.schoolId || session.impersonatorId) return [];
  const { notes, syncCookie } = await unseenReleaseNotes({ userId: session.userId, role: session.role });
  if (syncCookie) await rememberSeen(syncCookie);
  return notes.map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    date: n.publishedAt.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }),
  }));
}
