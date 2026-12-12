import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PLATFORM_ROLE_LABELS } from "@/lib/rbac";
import type { BriefItem } from "@/components/dashboard/dashboard-hero";
import { FlatStats, PlatformHero } from "@/components/platform/page-hero";
import { TeamPanel } from "@/components/platform/team-panel";
import { PreviewControls } from "@/components/platform/preview-controls";

export default async function PlatformTeamPage() {
  const session = await requirePermission("platform.team");
  const users = await prisma.user.findMany({
    where: { role: "SUPER_ADMIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, platformRole: true, isActive: true, lastLoginAt: true },
  });
  const active = users.filter((u) => u.isActive);
  const neverIn = active.filter((u) => !u.lastLoginAt).length;
  const byRole = (role: "OWNER" | "SUPPORT" | "BILLING") => active.filter((u) => (u.platformRole ?? "OWNER") === role).length;
  const chips: BriefItem[] = [
    ...(neverIn ? [{ value: String(neverIn), label: neverIn === 1 ? "hasn't signed in yet" : "haven't signed in yet", href: "#team", tone: "amber" as const }] : []),
  ];

  return (
    <div>
      <PlatformHero
        title={`${active.length} Super Admin${active.length === 1 ? "" : "s"} can run the platform.`}
        description="Owners can do everything. Support handles tickets, sign-ins and announcements; Billing handles plans, prices and invoices."
        chips={chips}
        emptyChip="Everyone has signed in"
        actions={<PreviewControls />}
      />
      <FlatStats
        className="mb-10"
        label="Super Admins by role"
        stats={[
          { label: PLATFORM_ROLE_LABELS.OWNER, value: String(byRole("OWNER")), note: "full access" },
          { label: PLATFORM_ROLE_LABELS.SUPPORT, value: String(byRole("SUPPORT")), note: "tickets, sign-ins, announcements" },
          { label: PLATFORM_ROLE_LABELS.BILLING, value: String(byRole("BILLING")), note: "plans, prices, invoices" },
          { label: "Deactivated", value: String(users.length - active.length), note: "can't sign in" },
        ]}
      />
      <div id="team" className="scroll-mt-24">
        <TeamPanel
          members={users.map((u) => ({
            id: u.id,
            email: u.email,
            role: u.platformRole ?? "OWNER",
            isActive: u.isActive,
            lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
            isMe: u.id === session.userId,
          }))}
        />
      </div>
    </div>
  );
}
