import { Check, Lock, Sparkles } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { assistantSetupFor } from "@/lib/ai/suggestions";
import { PLATFORM_ROLE_LABELS, roleCan, type Permission } from "@/lib/rbac";
import { PageHeader } from "@/components/shared/page-header";
import { AssistantChat } from "@/components/assistant/assistant-chat";

export const dynamic = "force-dynamic";

/** What the platform assistant can answer about, per platform permission (mirrors lib/ai/tools-platform). */
const AREAS: { label: string; needs: Permission }[] = [
  { label: "Schools, plans, usage counts and health", needs: "platform.manageSchools" },
  { label: "Setup progress and plans ending", needs: "platform.manageSchools" },
  { label: "Scheduled jobs and email delivery", needs: "platform.manageSchools" },
  { label: "Revenue, invoices and collections", needs: "platform.billing" },
  { label: "Support tickets (subject and status)", needs: "platform.support" },
  { label: "Platform announcements", needs: "platform.announce" },
  { label: "Platform changes (audit)", needs: "platform.audit" },
  { label: "The Super Admin team", needs: "platform.team" },
];

export default async function PlatformAssistantPage() {
  const session = await requirePermission("platform.ai");
  const setup = assistantSetupFor(session);
  const suggestions = setup ? [setup.brief, ...setup.suggestions] : [];
  const disabledReason = setup ? setup.disabledReason : "The platform assistant isn't available for your account.";

  const sidePanel = (
    <div className="surface p-4">
      <p className="text-label">What I can see</p>
      <p className="mt-1 text-xs text-muted-foreground">As {PLATFORM_ROLE_LABELS[session.platformRole ?? "OWNER"]}, answers come only from:</p>
      <ul className="mt-3 space-y-2 text-[0.8125rem]">
        {AREAS.filter((a) => roleCan(session, a.needs)).map((a) => (
          <li key={a.label} className="flex items-start gap-2">
            <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
            {a.label}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex items-start gap-2 border-t pt-3 text-xs text-muted-foreground">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <p>No school records or personal data: students, staff, parents, attendance, marks, fees and messages stay inside each school.</p>
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        icon={Sparkles}
        title="AI Assistant"
        description="Ask about schools, plans, billing, support and platform health in plain language."
      />
      <AssistantChat suggestions={suggestions} disabledReason={disabledReason} userName={session.name || session.email} sidePanel={sidePanel} />
    </div>
  );
}
