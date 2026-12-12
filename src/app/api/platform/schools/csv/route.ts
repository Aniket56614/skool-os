import { NextResponse } from "next/server";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { authorizeRoute } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { toCsv } from "@/lib/import";
import { cyclePrice, getPriceList } from "@/lib/billing";
import { healthFor, onboardingFor } from "@/lib/platform-insights";
import { PLAN_LABELS, isPlanLapsed } from "@/lib/plans";

export const dynamic = "force-dynamic";

/** Every school as a spreadsheet: plan, status, size, health, setup and (with billing access) price. */
export async function GET() {
  const auth = await authorizeRoute("platform.manageSchools");
  if (!auth.ok) return auth.response;
  const billing = roleCan(auth.session, "platform.billing");

  const schools = await prisma.school.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { students: { where: { status: "ACTIVE" } }, staff: { where: { employmentStatus: "ACTIVE" } } } } },
  });
  // One after another: each runs a few grouped queries in parallel itself (the pooler is small).
  const health = schools.length ? await healthFor(schools) : new Map();
  const onboarding = schools.length ? await onboardingFor(schools.map((s) => s.id)) : new Map();
  const prices = billing ? await getPriceList() : null;
  const day = (d: Date | null) => (d ? format(d, "yyyy-MM-dd") : "");

  const header = [
    "School",
    "City",
    "State",
    "Status",
    "Plan",
    "Trial",
    "Plan ends",
    "Plan lapsed",
    "Active students",
    "Active staff",
    "Health score",
    "Health",
    "Setup steps done",
    "Tags",
    "Joined",
    ...(billing ? ["Billing cycle", "Price per cycle (INR, before GST)"] : []),
  ];
  const rows = schools.map((s) => {
    const h = health.get(s.id);
    const ob = onboarding.get(s.id);
    return [
      s.name,
      s.city ?? "",
      s.state ?? "",
      s.deletionScheduledAt ? "Deleting" : s.isActive ? "Active" : "Inactive",
      PLAN_LABELS[s.plan],
      s.planIsTrial ? "Yes" : "No",
      day(s.planExpiresAt),
      isPlanLapsed(s) ? "Yes" : "No",
      s._count.students,
      s._count.staff,
      h?.score ?? "",
      h?.label ?? "",
      ob ? `${ob.completed}/${ob.total}` : "",
      s.tags.join("; "),
      day(s.createdAt),
      ...(billing && prices ? [s.billingCycle === "YEARLY" ? "Yearly" : "Monthly", cyclePrice(s, prices)] : []),
    ];
  });

  return new NextResponse(toCsv([header, ...rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="schools-${format(new Date(), "yyyy-MM-dd")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
