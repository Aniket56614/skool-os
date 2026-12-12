"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { assertAuthenticated, assertPermission } from "@/lib/auth/guard";
import { recordAudit } from "@/lib/audit";
import { roleCan } from "@/lib/rbac";
import { notifySuperAdmins } from "@/lib/platform-notify";
import { GATED_MODULES, PLAN_LABELS, schoolLimits } from "@/lib/plans";
import { countActive } from "@/lib/school-limits";

type Result = { error?: string; success?: string; ticketId?: string };

const requestSchema = z.object({
  /** A plan, or a single module key to add on its own. */
  target: z.string().min(1).max(40),
  note: z.string().trim().max(1000).optional(),
});

/**
 * A school leader asks for a bigger plan or one extra module. It becomes a
 * support ticket (so the conversation has a home) and the platform team that
 * handles plans is notified straight away. A second request within a week
 * adds to the open one instead of starting another.
 */
export async function requestUpgrade(input: z.infer<typeof requestSchema>): Promise<Result> {
  const session = await assertPermission("support.tickets");
  if (!session.schoolId) return { error: "No school context." };
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { target, note } = parsed.data;
  const plan = (["BASIC", "STANDARD", "ADVANCED"] as const).find((p) => p === target);
  const mod = GATED_MODULES.find((m) => m.key === target);
  if (!plan && !mod) return { error: "Pick a plan or a module." };
  const wanted = plan ? `the ${PLAN_LABELS[plan]} plan` : `${mod!.label}`;

  const school = await prisma.school.findUniqueOrThrow({ where: { id: session.schoolId }, select: { name: true, plan: true } });
  const authorName = session.name || session.email;
  const body = [`We'd like to move to ${wanted}.`, note ? `\n${note}` : "", `\n\nCurrently on ${PLAN_LABELS[school.plan]}.`].join("");

  const recent = await prisma.supportTicket.findFirst({
    where: { schoolId: session.schoolId, status: { not: "RESOLVED" }, subject: { startsWith: "Upgrade request" }, createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    select: { id: true, number: true },
  });
  let ticketId: string;
  if (recent) {
    await prisma.$transaction([
      prisma.supportTicketMessage.create({ data: { ticketId: recent.id, authorId: session.userId, authorName, fromPlatform: false, body } }),
      prisma.supportTicket.update({ where: { id: recent.id }, data: { status: "OPEN", lastMessageAt: new Date() } }),
    ]);
    ticketId = recent.id;
  } else {
    const ticket = await prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.create({
        data: {
          schoolId: session.schoolId!,
          createdById: session.userId,
          createdByName: authorName,
          subject: `Upgrade request: ${wanted}`,
          messages: { create: { authorId: session.userId, authorName, fromPlatform: false, body } },
        },
      });
      await recordAudit(session, { action: "CREATE", entityType: "SupportTicket", entityId: ticket.id, entityLabel: `#${ticket.number} ${ticket.subject}`, after: ticket }, tx);
      return ticket;
    });
    ticketId = ticket.id;
  }
  await notifySuperAdmins({
    kind: "upgrade-request",
    title: `${school.name} wants ${wanted}`,
    body: note?.slice(0, 160) || `Currently on ${PLAN_LABELS[school.plan]}.`,
    href: `/platform/tickets/${ticketId}`,
    permission: "platform.plans",
  });
  revalidatePath("/help");
  revalidatePath("/plan");
  return { success: "Sent. The platform team will get back to you on your Help & Support page.", ticketId };
}

export type LimitStatus = { label: string; used: number; limit: number; pct: number }[];

/**
 * For the near-limit banner, fetched after the page loads: the plan limits
 * this school has used 90% or more of. Only for leaders who can ask for more.
 */
export async function nearLimitStatus(): Promise<LimitStatus> {
  const session = await assertAuthenticated();
  if (!session.schoolId || session.impersonatorId || !roleCan(session, "support.tickets")) return [];
  const school = await prisma.school.findUnique({
    where: { id: session.schoolId },
    select: { plan: true, planExpiresAt: true, extraModules: true, disabledModules: true, maxStudents: true, maxStaff: true, maxStorageMb: true },
  });
  if (!school) return [];
  const limits = schoolLimits(school);
  const [students, staff, storage] = await Promise.all([
    limits.students ? countActive(session.schoolId, "students") : Promise.resolve(0),
    limits.staff ? countActive(session.schoolId, "staff") : Promise.resolve(0),
    limits.storageMb ? prisma.attachment.aggregate({ where: { schoolId: session.schoolId }, _sum: { fileSize: true } }) : Promise.resolve(null),
  ]);
  const rows: LimitStatus = [];
  const add = (label: string, used: number, limit: number | null) => {
    if (!limit) return;
    const pct = Math.round((used / limit) * 100);
    if (pct >= 90) rows.push({ label, used, limit, pct });
  };
  add("students", students, limits.students);
  add("staff", staff, limits.staff);
  add("storage (MB)", Math.round((storage?._sum.fileSize ?? 0) / 1024 / 1024), limits.storageMb);
  return rows;
}
