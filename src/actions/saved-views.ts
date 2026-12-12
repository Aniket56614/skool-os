"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertPermission } from "@/lib/auth/guard";

type Result = { error?: string; success?: string };

/** The filters each list understands; anything else is dropped from a saved view. */
const SCOPE_KEYS = { schools: ["q", "tag", "plan", "status"] } as const;
type Scope = keyof typeof SCOPE_KEYS;

const MAX_VIEWS = 12;

const viewSchema = z.object({
  scope: z.enum(["schools"]),
  name: z.string().trim().min(2, "Name the view").max(40, "Keep the name under 40 characters"),
  query: z.string().max(500),
});

function cleanQuery(scope: Scope, query: string): string {
  const raw = new URLSearchParams(query);
  const kept = new URLSearchParams();
  for (const key of SCOPE_KEYS[scope]) {
    const value = raw.get(key)?.trim();
    if (value) kept.set(key, value.slice(0, 100));
  }
  return kept.toString();
}

/**
 * Saves the current filters as a named view for the signed-in Super Admin
 * (views are personal, like bookmarks). Not audited: it changes no school data.
 */
export async function saveView(input: z.infer<typeof viewSchema>): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const parsed = viewSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid view." };
  const query = cleanQuery(parsed.data.scope, parsed.data.query);
  if (!query) return { error: "Pick some filters first, then save them as a view." };

  const existing = await prisma.savedView.findMany({ where: { userId: session.userId, scope: parsed.data.scope }, select: { id: true, name: true } });
  const same = existing.find((v) => v.name.toLowerCase() === parsed.data.name.toLowerCase());
  if (same) {
    await prisma.savedView.update({ where: { id: same.id }, data: { query } });
  } else {
    if (existing.length >= MAX_VIEWS) return { error: `You can keep up to ${MAX_VIEWS} views. Remove one first.` };
    await prisma.savedView.create({ data: { userId: session.userId, scope: parsed.data.scope, name: parsed.data.name, query } });
  }
  revalidatePath("/platform/schools");
  return { success: same ? `View “${parsed.data.name}” updated.` : `Saved as “${parsed.data.name}”.` };
}

export async function deleteView(id: string): Promise<Result> {
  const session = await assertPermission("platform.manageSchools");
  const { count } = await prisma.savedView.deleteMany({ where: { id, userId: session.userId } });
  if (!count) return { error: "View not found." };
  revalidatePath("/platform/schools");
  return { success: "View removed." };
}
