import { Languages } from "lucide-react";
import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { PageHeader } from "@/components/shared/page-header";
import { LanguageWorkspace } from "@/components/messaging/language-workspace";

export default async function MessageLanguagesPage() {
  const session = await requireUser();
  const [user, settings] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.userId }, select: { messageLanguage: true } }),
    session.schoolId ? prisma.schoolMessaging.findUnique({ where: { schoolId: session.schoolId }, select: { approvedLanguages: true } }) : null,
  ]);
  return <div><PageHeader title="Message Languages" description="Receive school updates in English, Hindi or Marathi." icon={Languages} /><LanguageWorkspace preference={user?.messageLanguage ?? "en"} approvedLanguages={settings?.approvedLanguages ?? ["en"]} canManage={!!session.schoolId && roleCan(session, "school.manage")} /></div>;
}
