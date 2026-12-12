import "server-only";

import { z } from "zod";
import type { Prisma, SchoolPlan, TicketStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { roleCan, type Permission } from "@/lib/rbac";
import type { SessionPayload } from "@/lib/auth/session";
import { healthFor, onboardingFor, storageUsedBytes, ONBOARDING_STEPS } from "@/lib/platform-insights";
import { getPriceList, isPaying, monthlyValue } from "@/lib/billing";
import { GATED_MODULES, PLAN_LABELS, SCHOOL_PLANS, effectiveModules, isPlanLapsed, schoolLimits } from "@/lib/plans";
import { MAX_LIST, daysAfter, daysBefore, iso, noParams, rupees } from "./toolkit";

/**
 * SECURITY MODEL — platform assistant (Super Admins outside any school).
 *
 * - Platform data only. These tools read schools, plans, usage COUNTS, health
 *   scores, billing, support tickets (subject/status only), job/email health,
 *   the Super Admin team and platform announcements. No tool returns a school's
 *   internal records or any school user's personal data: no students, staff,
 *   parents, attendance, marks, individual fees, messages, ticket message
 *   bodies, school-user names, emails or phone numbers.
 * - Access follows the Super Admin's platform role. Each tool names the
 *   platform.* permission it needs and is filtered out (and refused on
 *   execution) for anyone without it — e.g. Support never sees revenue,
 *   Billing never sees tickets.
 * - Nothing is scoped by model-supplied ids: schools are looked up by name and
 *   every argument is validated by zod before use.
 */

export type PlatformCtx = { session: SessionPayload; today: Date };

type PlatformTool<S extends z.ZodType> = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  schema: S;
  /** Every platform.* permission the tool needs (on top of platform.ai). */
  needs: Permission[];
  run: (ctx: PlatformCtx, args: z.infer<S>) => Promise<unknown>;
};

function platformTool<S extends z.ZodType>(def: PlatformTool<S>): PlatformTool<S> {
  return def;
}

const can = (ctx: PlatformCtx, perm: Permission) => roleCan(ctx.session, perm);

/** Finds schools by (part of) their name. Platform-wide by design — every school is in a Super Admin's scope. */
async function findSchools(query: string) {
  return prisma.school.findMany({
    where: { OR: [{ name: { contains: query, mode: "insensitive" } }, { slug: { contains: query, mode: "insensitive" } }] },
    orderBy: { name: "asc" },
    take: 6,
  });
}

const planEnum = z.enum(["BASIC", "STANDARD", "ADVANCED"]);
const planParam = { type: "string", enum: SCHOOL_PLANS, description: "Only schools on this plan." };

// ---------------------------------------------------------------------------
// Schools
// ---------------------------------------------------------------------------

const platformOverview = platformTool({
  name: "platform_overview",
  description:
    "Headline numbers for the whole platform: schools (total, active, inactive, new this month, on trial, by plan), school users who signed in in the last 30 days, and — when the user may see them — open support tickets and monthly recurring revenue. Use for any 'summary', 'overview' or 'how are we doing' question.",
  parameters: noParams,
  schema: z.object({}),
  needs: ["platform.manageSchools"],
  async run(ctx) {
    const monthStart = new Date(Date.UTC(ctx.today.getUTCFullYear(), ctx.today.getUTCMonth(), 1));
    const schools = await prisma.school.findMany({
      select: { isActive: true, plan: true, planIsTrial: true, planExpiresAt: true, createdAt: true, billingCycle: true, customPrice: true },
    });
    const activeUsers = await prisma.user.count({ where: { schoolId: { not: null }, isActive: true, lastLoginAt: { gte: daysBefore(ctx.today, 30) } } });
    const active = schools.filter((s) => s.isActive);
    const result: Record<string, unknown> = {
      totalSchools: schools.length,
      activeSchools: active.length,
      inactiveSchools: schools.length - active.length,
      newThisMonth: schools.filter((s) => s.createdAt >= monthStart).length,
      onTrial: active.filter((s) => s.planIsTrial && !isPlanLapsed(s)).length,
      activeSchoolsByPlan: Object.fromEntries(SCHOOL_PLANS.map((p) => [PLAN_LABELS[p], active.filter((s) => s.plan === p).length])),
      schoolUsersSignedInLast30Days: activeUsers,
    };
    if (can(ctx, "platform.support")) result.openSupportTickets = await prisma.supportTicket.count({ where: { status: "OPEN" } });
    if (can(ctx, "platform.billing")) {
      const prices = await getPriceList();
      result.monthlyRecurringRevenueInr = rupees(schools.filter((s) => isPaying(s)).reduce((sum, s) => sum + monthlyValue(s, prices), 0));
    }
    return result;
  },
});

const listSchools = platformTool({
  name: "list_schools",
  description:
    "List schools with their plan, status, location, active student/staff COUNTS against plan limits, and when they joined. Optional filters: plan, active/inactive, name search, joined within N days.",
  parameters: {
    type: "object",
    properties: {
      plan: planParam,
      status: { type: "string", enum: ["active", "inactive", "all"], description: "Default all." },
      search: { type: "string", description: "Part of the school's name." },
      joinedWithinDays: { type: "integer", description: "Only schools created in the last N days (1-365)." },
    },
    additionalProperties: false,
  },
  schema: z.object({
    plan: planEnum.optional(),
    status: z.enum(["active", "inactive", "all"]).default("all"),
    search: z.string().trim().max(80).optional(),
    joinedWithinDays: z.number().int().min(1).max(365).optional(),
  }),
  needs: ["platform.manageSchools"],
  async run(ctx, args) {
    const where: Prisma.SchoolWhereInput = {
      ...(args.plan ? { plan: args.plan } : {}),
      ...(args.status === "all" ? {} : { isActive: args.status === "active" }),
      ...(args.search ? { name: { contains: args.search, mode: "insensitive" } } : {}),
      ...(args.joinedWithinDays ? { createdAt: { gte: daysBefore(ctx.today, args.joinedWithinDays) } } : {}),
    };
    const [total, schools] = await Promise.all([
      prisma.school.count({ where }),
      prisma.school.findMany({
        where,
        orderBy: { name: "asc" },
        take: MAX_LIST,
        include: { _count: { select: { students: { where: { status: "ACTIVE" } }, staff: { where: { employmentStatus: "ACTIVE" } } } } },
      }),
    ]);
    return {
      total,
      truncated: total > schools.length,
      schools: schools.map((s) => {
        const limits = schoolLimits(s);
        return {
          name: s.name,
          location: [s.city, s.state].filter(Boolean).join(", ") || null,
          plan: PLAN_LABELS[s.plan] + (s.planIsTrial ? " (trial)" : ""),
          planEnds: s.planExpiresAt ? iso(s.planExpiresAt) : null,
          planLapsed: isPlanLapsed(s),
          active: s.isActive,
          scheduledForDeletion: s.deletionScheduledAt ? iso(s.deletionScheduledAt) : null,
          activeStudents: s._count.students,
          studentLimit: limits.students,
          activeStaff: s._count.staff,
          staffLimit: limits.staff,
          joined: iso(s.createdAt),
        };
      }),
    };
  },
});

const schoolDetails = platformTool({
  name: "school_details",
  description:
    "One school's platform profile: plan and modules, usage counts vs limits, storage, health score and what feeds it, setup checklist progress, last activity date, active logins counted by role, support-access setting, and (when the user may see billing) billing terms and unpaid invoices. Never includes the school's people or records.",
  parameters: {
    type: "object",
    properties: { school: { type: "string", description: "The school's name (or part of it)." } },
    required: ["school"],
    additionalProperties: false,
  },
  schema: z.object({ school: z.string().trim().min(1).max(80) }),
  needs: ["platform.manageSchools"],
  async run(ctx, { school: query }) {
    const matches = await findSchools(query);
    if (matches.length === 0) return { error: `No school matches "${query}".` };
    if (matches.length > 1 && !matches.some((m) => m.name.toLowerCase() === query.toLowerCase()))
      return { ambiguous: true, matches: matches.map((m) => m.name), note: "Ask which school they mean." };
    const school = matches.find((m) => m.name.toLowerCase() === query.toLowerCase()) ?? matches[0];
    const id = school.id;

    const [students, staff, roleCounts, lastLogin] = await Promise.all([
      prisma.student.count({ where: { schoolId: id, status: "ACTIVE" } }),
      prisma.staff.count({ where: { schoolId: id, employmentStatus: "ACTIVE" } }),
      prisma.user.groupBy({ by: ["role"], where: { schoolId: id, isActive: true }, _count: { _all: true } }),
      prisma.user.aggregate({ where: { schoolId: id }, _max: { lastLoginAt: true } }),
    ]);
    // One after another: each runs a few grouped queries itself (the pooler is small).
    const health = (await healthFor([school])).get(id)!;
    const onboarding = (await onboardingFor([id])).get(id)!;
    const storage = (await storageUsedBytes([id])).get(id) ?? 0;
    const limits = schoolLimits(school);
    const modules = new Set(effectiveModules(school));

    const result: Record<string, unknown> = {
      name: school.name,
      location: [school.city, school.state].filter(Boolean).join(", ") || null,
      active: school.isActive,
      joined: iso(school.createdAt),
      plan: PLAN_LABELS[school.plan] + (school.planIsTrial ? " (trial)" : ""),
      planEnds: school.planExpiresAt ? iso(school.planExpiresAt) : null,
      planLapsed: isPlanLapsed(school),
      modulesOn: GATED_MODULES.filter((m) => modules.has(m.key)).map((m) => m.label),
      modulesOff: GATED_MODULES.filter((m) => !modules.has(m.key)).map((m) => m.label),
      usage: {
        activeStudents: students,
        studentLimit: limits.students,
        activeStaff: staff,
        staffLimit: limits.staff,
        storageMb: Math.round(storage / 1024 / 1024),
        storageLimitMb: limits.storageMb,
      },
      health: { score: health.score, label: health.label, ...health.parts },
      setup: {
        completed: onboarding.completed,
        total: onboarding.total,
        notDoneYet: ONBOARDING_STEPS.filter((s) => !onboarding.done[s.key]).map((s) => s.label),
      },
      lastSignInByAnyUser: lastLogin._max.lastLoginAt ? iso(lastLogin._max.lastLoginAt) : null,
      activeLoginsByRole: Object.fromEntries(roleCounts.map((r) => [r.role, r._count._all])),
      supportAccess: school.supportAccess,
    };
    if (can(ctx, "platform.billing")) {
      const unpaid = await prisma.invoice.findMany({ where: { schoolId: id, status: "UNPAID" }, orderBy: { dueDate: "asc" }, take: 10 });
      result.billing = {
        cycle: school.billingCycle,
        negotiatedPriceInr: school.customPrice === null ? null : rupees(school.customPrice),
        unpaidInvoices: unpaid.map((i) => ({ number: i.number, amountInr: rupees(i.amount), due: iso(i.dueDate), overdue: i.dueDate < ctx.today })),
      };
    }
    return result;
  },
});

const schoolsNeedingAttention = platformTool({
  name: "schools_needing_attention",
  description:
    "Schools to follow up with: low health score (going quiet / at risk), stuck in setup (less than half the checklist done), and plans that have lapsed or end within N days. Only schools older than two weeks are judged on health and setup.",
  parameters: {
    type: "object",
    properties: { planEndsWithinDays: { type: "integer", description: "Window for plan endings (1-90). Default 30." } },
    additionalProperties: false,
  },
  schema: z.object({ planEndsWithinDays: z.number().int().min(1).max(90).default(30) }),
  needs: ["platform.manageSchools"],
  async run(ctx, { planEndsWithinDays }) {
    const settled = await prisma.school.findMany({ where: { isActive: true, createdAt: { lte: daysBefore(ctx.today, 14) } } });
    const health = settled.length ? await healthFor(settled) : new Map();
    const onboarding = settled.length ? await onboardingFor(settled.map((s) => s.id)) : new Map();
    const expiring = await prisma.school.findMany({
      where: { isActive: true, planExpiresAt: { not: null, lte: daysAfter(ctx.today, planEndsWithinDays) } },
      orderBy: { planExpiresAt: "asc" },
      take: MAX_LIST,
    });
    return {
      lowHealth: settled
        .map((s) => ({ school: s.name, score: health.get(s.id)?.score ?? 0, label: health.get(s.id)?.label }))
        .filter((s) => s.score < 40)
        .sort((a, b) => a.score - b.score)
        .slice(0, MAX_LIST),
      stuckInSetup: settled
        .map((s) => ({ school: s.name, completed: onboarding.get(s.id)?.completed ?? 0, total: onboarding.get(s.id)?.total ?? ONBOARDING_STEPS.length }))
        .filter((s) => s.completed < s.total / 2)
        .slice(0, MAX_LIST),
      plansLapsedOrEnding: expiring.map((s) => ({
        school: s.name,
        plan: PLAN_LABELS[s.plan] + (s.planIsTrial ? " (trial)" : ""),
        ends: iso(s.planExpiresAt!),
        lapsed: isPlanLapsed(s),
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// Billing (platform.billing)
// ---------------------------------------------------------------------------

const billingSummary = platformTool({
  name: "billing_summary",
  description:
    "Platform revenue: monthly recurring revenue and annual run rate (total and by plan), paying schools, amount collected in the last N days, and unpaid/overdue invoices by school.",
  parameters: {
    type: "object",
    properties: { collectedWithinDays: { type: "integer", description: "Look-back for collections (1-365). Default 30." } },
    additionalProperties: false,
  },
  schema: z.object({ collectedWithinDays: z.number().int().min(1).max(365).default(30) }),
  needs: ["platform.billing"],
  async run(ctx, { collectedWithinDays }) {
    const [prices, schools, unpaid, collected] = await Promise.all([
      getPriceList(),
      prisma.school.findMany({ select: { isActive: true, plan: true, planIsTrial: true, planExpiresAt: true, billingCycle: true, customPrice: true } }),
      prisma.invoice.findMany({ where: { status: "UNPAID" }, orderBy: { dueDate: "asc" }, take: MAX_LIST, include: { school: { select: { name: true } } } }),
      prisma.invoice.aggregate({ where: { status: "PAID", paidAt: { gte: daysBefore(ctx.today, collectedWithinDays) } }, _sum: { amount: true } }),
    ]);
    const paying = schools.filter((s) => isPaying(s));
    const mrrFor = (plan?: SchoolPlan) => paying.filter((s) => !plan || s.plan === plan).reduce((sum, s) => sum + monthlyValue(s, prices), 0);
    const mrr = mrrFor();
    return {
      monthlyRecurringRevenueInr: rupees(mrr),
      annualRunRateInr: rupees(mrr * 12),
      payingSchools: paying.length,
      mrrByPlanInr: Object.fromEntries(SCHOOL_PLANS.map((p) => [PLAN_LABELS[p], rupees(mrrFor(p))])),
      [`collectedLast${collectedWithinDays}DaysInr`]: rupees(collected._sum.amount),
      unpaidInvoices: unpaid.map((i) => ({
        school: i.school.name,
        number: i.number,
        amountInr: rupees(i.amount),
        due: iso(i.dueDate),
        overdue: i.dueDate < ctx.today,
      })),
      unpaidListTruncated: unpaid.length === MAX_LIST,
    };
  },
});

// ---------------------------------------------------------------------------
// Support (platform.support)
// ---------------------------------------------------------------------------

const TICKET_STATUSES: Record<string, TicketStatus[]> = {
  needs_reply: ["OPEN"],
  waiting_on_school: ["WAITING_ON_SCHOOL"],
  resolved: ["RESOLVED"],
  all: ["OPEN", "WAITING_ON_SCHOOL", "RESOLVED"],
};

const supportTickets = platformTool({
  name: "support_tickets",
  description:
    "Support tickets raised by schools: ticket number, subject, school, status and when it was raised / last updated. Message contents and who raised it are not available. Optional status filter and school name.",
  parameters: {
    type: "object",
    properties: {
      status: { type: "string", enum: Object.keys(TICKET_STATUSES), description: "Default needs_reply." },
      school: { type: "string", description: "Part of a school's name." },
    },
    additionalProperties: false,
  },
  schema: z.object({
    status: z.enum(["needs_reply", "waiting_on_school", "resolved", "all"]).default("needs_reply"),
    school: z.string().trim().max(80).optional(),
  }),
  needs: ["platform.support"],
  async run(_ctx, { status, school }) {
    const where: Prisma.SupportTicketWhereInput = {
      status: { in: TICKET_STATUSES[status] },
      ...(school ? { school: { name: { contains: school, mode: "insensitive" } } } : {}),
    };
    const [total, tickets] = await Promise.all([
      prisma.supportTicket.count({ where }),
      prisma.supportTicket.findMany({ where, orderBy: { lastMessageAt: "desc" }, take: MAX_LIST, include: { school: { select: { name: true } } } }),
    ]);
    return {
      total,
      truncated: total > tickets.length,
      tickets: tickets.map((t) => ({
        number: t.number,
        subject: t.subject,
        school: t.school.name,
        status: t.status,
        raised: iso(t.createdAt),
        lastActivity: iso(t.lastMessageAt),
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

const platformHealth = platformTool({
  name: "platform_health",
  description: "Technical health: the last run of each scheduled job (ok or failed), job failures in the last 7 days, and email delivery counts (sent/failed) for the last 7 days.",
  parameters: noParams,
  schema: z.object({}),
  needs: ["platform.manageSchools"],
  async run(ctx) {
    const since = daysBefore(ctx.today, 7);
    const [lastRuns, failures, emails] = await Promise.all([
      prisma.cronRun.findMany({ orderBy: { startedAt: "desc" }, distinct: ["job"] }),
      prisma.cronRun.findMany({ where: { ok: false, startedAt: { gte: since } }, orderBy: { startedAt: "desc" }, take: 10 }),
      prisma.emailLog.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    ]);
    return {
      scheduledJobs: lastRuns.map((r) => ({ job: r.job, lastRun: r.startedAt.toISOString(), ok: r.ok })),
      jobFailuresLast7Days: failures.map((r) => ({ job: r.job, at: r.startedAt.toISOString(), error: r.error?.slice(0, 200) ?? null })),
      emailsLast7Days: Object.fromEntries(emails.map((e) => [e.status, e._count._all])),
    };
  },
});

const superAdminTeam = platformTool({
  name: "super_admin_team",
  description: "The platform's own Super Admin team: each member's email, platform role (Owner/Support/Billing), whether active, and last sign-in.",
  parameters: noParams,
  schema: z.object({}),
  needs: ["platform.team"],
  async run() {
    const users = await prisma.user.findMany({
      where: { role: "SUPER_ADMIN" },
      orderBy: { createdAt: "asc" },
      select: { email: true, platformRole: true, isActive: true, lastLoginAt: true },
    });
    return users.map((u) => ({
      email: u.email,
      role: u.platformRole ?? "OWNER",
      active: u.isActive,
      lastSignIn: u.lastLoginAt ? iso(u.lastLoginAt) : null,
    }));
  },
});

const recentAnnouncements = platformTool({
  name: "recent_announcements",
  description: "Platform announcements sent to schools: title, audience, which plans, how many schools/recipients, banner end date and when it was sent.",
  parameters: noParams,
  schema: z.object({}),
  needs: ["platform.announce"],
  async run() {
    const rows = await prisma.platformAnnouncement.findMany({ orderBy: { createdAt: "desc" }, take: 10 });
    return rows.map((a) => ({
      title: a.title,
      audience: a.audience,
      plan: a.plan ? PLAN_LABELS[a.plan] : "every school",
      schools: a.schoolCount,
      recipients: a.recipientCount,
      bannerUntil: a.bannerEndsAt ? iso(a.bannerEndsAt) : null,
      sent: iso(a.createdAt),
    }));
  },
});

const platformChanges = platformTool({
  name: "platform_changes",
  description:
    "Recent platform-level changes made by Super Admins: what kind of thing changed (created/updated/deleted + type), which school, who made it and when. Record names and details are not included.",
  parameters: {
    type: "object",
    properties: { days: { type: "integer", description: "Look-back window in days (1-90). Default 7." } },
    additionalProperties: false,
  },
  schema: z.object({ days: z.number().int().min(1).max(90).default(7) }),
  needs: ["platform.audit"],
  async run(ctx, { days }) {
    // Super Admin changes only. Labels and descriptions are left out: inside a support session they can name a school's people.
    const where: Prisma.AuditLogWhereInput = {
      createdAt: { gte: daysBefore(ctx.today, days) },
      OR: [{ userRole: "SUPER_ADMIN" }, { impersonatorId: { not: null } }],
    };
    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: MAX_LIST, include: { school: { select: { name: true } } } }),
    ]);
    return {
      total,
      truncated: total > rows.length,
      changes: rows.map((e) => ({
        action: e.action,
        type: e.entityType,
        school: e.school?.name ?? null,
        by: e.impersonatorId ? "a Super Admin (during a support session)" : e.userName,
        at: e.createdAt.toISOString(),
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPlatformTool = PlatformTool<any>;

const PLATFORM_TOOLS: AnyPlatformTool[] = [
  platformOverview,
  listSchools,
  schoolDetails,
  schoolsNeedingAttention,
  billingSummary,
  supportTickets,
  platformHealth,
  superAdminTeam,
  recentAnnouncements,
  platformChanges,
];

/** A Super Admin working at platform level (not inside a school via View As or a support login). */
export function isPlatformSession(session: SessionPayload) {
  return session.role === "SUPER_ADMIN" && !session.schoolId;
}

export function platformToolsForSession(session: SessionPayload): AnyPlatformTool[] {
  if (!isPlatformSession(session) || !roleCan(session, "platform.ai")) return [];
  return PLATFORM_TOOLS.filter((t) => t.needs.every((p) => roleCan(session, p)));
}

export function platformToolSpecs(session: SessionPayload) {
  return platformToolsForSession(session).map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters }));
}

export async function executePlatformTool(session: SessionPayload, name: string, rawArguments: string): Promise<unknown> {
  // Re-checked here: the model only ever sees allowed tools, but a hallucinated or injected call is refused too.
  const def = platformToolsForSession(session).find((t) => t.name === name);
  if (!def) return { error: "This tool is not available to your platform role." };

  let parsedJson: unknown = {};
  try {
    parsedJson = rawArguments ? JSON.parse(rawArguments) : {};
  } catch {
    return { error: "Arguments were not valid JSON." };
  }
  const parsed = def.schema.safeParse(parsedJson);
  if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.issues[0]?.message ?? "unknown"}` };

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  try {
    return await def.run({ session, today }, parsed.data);
  } catch (err) {
    console.error(`[assistant] platform tool ${name} failed`, err);
    return { error: "The data could not be retrieved right now." };
  }
}
