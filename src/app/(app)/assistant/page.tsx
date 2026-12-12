import { requirePermission } from "@/lib/auth/guard";
import { assistantSetupFor } from "@/lib/ai/suggestions";
import { roleCan } from "@/lib/rbac";
import { getAdminDashboardData } from "@/lib/dashboard/admin";
import { PageHeader } from "@/components/shared/page-header";
import { AssistantChat } from "@/components/assistant/assistant-chat";
import { InsightsWidget } from "@/components/dashboard/widgets";
import { Sparkles } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const session = await requirePermission("ai.use");
  // requirePermission("ai.use") already passed, so setup is only null without a school.
  const setup = assistantSetupFor(session);
  const suggestions = setup ? [setup.brief, ...setup.suggestions] : [];
  const disabledReason = setup ? setup.disabledReason : "The assistant needs a school to answer questions about.";

  // School-wide insights are only computed for leadership/admin roles.
  const showInsights = !!session.schoolId && roleCan(session, "dashboard.admin");
  const insights = showInsights ? (await getAdminDashboardData(session.schoolId!, session, session.userId)).insights : [];

  const sidePanel = showInsights ? (
    <div className="surface relative overflow-hidden p-4">
      <div aria-hidden className="pointer-events-none absolute -top-20 -right-20 size-44 rounded-full bg-violet/10 blur-3xl" />
      <p className="text-label relative mb-1.5">School insights</p>
      <InsightsWidget insights={insights} canUseAi={false} />
    </div>
  ) : undefined;

  return (
    <div>
      <PageHeader
        title="AI Assistant"
        description="Ask questions in plain language about attendance, fees, exams, tasks and more."
        icon={Sparkles}
        tone="violet"
      />
      <AssistantChat
        suggestions={suggestions}
        disabledReason={disabledReason}
        userName={session.name || session.email}
        sidePanel={sidePanel}
      />
    </div>
  );
}
