import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { msAgo } from "@/lib/clock";
import { roleCan } from "@/lib/rbac";
import { getPlatformSettings } from "@/lib/platform-settings";
import { Heading, PlatformHero } from "@/components/platform/page-hero";
import { CrumbLabel } from "@/components/layout/crumb-labels";
import { Button } from "@/components/ui/button";
import { TicketAssignSelect, TicketReplyForm, TicketStatusSelect } from "@/components/support/ticket-components";
import { TicketThread } from "@/components/support/ticket-thread";
import { SupportLoginDialog } from "@/components/platform/support-login-dialog";
import { MetaPill } from "@/components/platform/platform-ui";
import { supportLoginState } from "@/lib/support-login-state";

export default async function PlatformTicketPage({ params }: PageProps<"/platform/tickets/[id]">) {
  const session = await requirePermission("platform.support");
  const { id } = await params;
  const ticket = await prisma.supportTicket.findUnique({
    where: { id },
    include: {
      messages: {
        orderBy: { createdAt: "asc" },
        include: { attachments: { select: { id: true, fileName: true, fileUrl: true } } },
      },
      school: { select: { id: true, name: true } },
    },
  });
  if (!ticket) notFound();

  const [login, superAdmins, savedReplies, settings] = await Promise.all([
    supportLoginState(ticket.school.id, session.userId),
    prisma.user.findMany({
      where: { role: "SUPER_ADMIN", isActive: true },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, platformRole: true },
    }),
    prisma.savedReply.findMany({ orderBy: { title: "asc" }, select: { id: true, title: true, body: true } }),
    getPlatformSettings(),
  ]);
  const people = superAdmins
    .filter((u) => roleCan({ role: "SUPER_ADMIN", platformRole: u.platformRole }, "platform.support"))
    .map((u) => ({ id: u.id, name: u.id === session.userId ? `${u.name || u.email} (you)` : u.name || u.email }));
  const late = ticket.status === "OPEN" && ticket.lastMessageAt < msAgo(settings.ticketSlaHours * 3_600_000);

  return (
    <div>
      <CrumbLabel id={ticket.id} label={`#${ticket.number} ${ticket.subject}`} />
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-3">
        <Link href="/platform/tickets">
          <ArrowLeft /> Support Tickets
        </Link>
      </Button>
      <PlatformHero
        title={
          <>
            <span className="text-subtle-foreground tabular-nums">#{ticket.number}</span> {ticket.subject}
          </>
        }
        description={
          <>
            Raised by {ticket.createdByName} at{" "}
            <Link href={`/platform/schools/${ticket.school.id}`} className="text-foreground underline-offset-4 hover:text-primary hover:underline">
              {ticket.school.name}
            </Link>{" "}
            {formatDistanceToNow(ticket.createdAt, { addSuffix: true })}.
          </>
        }
        actions={<SupportLoginDialog schoolId={ticket.school.id} state={login} defaultReason={`Ticket #${ticket.number}: ${ticket.subject}`} />}
      />

      <div className="mb-8 flex flex-wrap items-center gap-x-5 gap-y-3 border-y py-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Status</span>
          <TicketStatusSelect ticketId={ticket.id} status={ticket.status} />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Assigned to</span>
          <TicketAssignSelect ticketId={ticket.id} assigneeId={ticket.assignedToId} people={people} />
        </label>
        {late ? <MetaPill tone="danger">Late · waiting {formatDistanceToNow(ticket.lastMessageAt)}</MetaPill> : null}
      </div>

      <div className="max-w-3xl space-y-8">
        <TicketThread messages={ticket.messages} viewer="platform" />
        <section>
          <Heading description="The school sees replies on their Help & Support page. Internal notes stay with Super Admins.">Reply</Heading>
          <div className="surface p-4 sm:p-5">
            <TicketReplyForm ticketId={ticket.id} side="platform" savedReplies={savedReplies} />
          </div>
        </section>
      </div>
    </div>
  );
}
