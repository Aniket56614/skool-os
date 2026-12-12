import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, LifeBuoy } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { CloseTicketButton, TicketReplyForm } from "@/components/support/ticket-components";
import { TICKET_STATUS_LABELS, TICKET_TONES, TicketThread } from "@/components/support/ticket-thread";

export default async function HelpTicketPage({ params }: PageProps<"/help/[id]">) {
  const session = await requirePermission("support.tickets");
  const { id } = await params;
  const ticket = session.schoolId
    ? await prisma.supportTicket.findFirst({
        where: { id, schoolId: session.schoolId },
        include: {
          // Internal notes are between Super Admins only.
          messages: {
            where: { isInternal: false },
            orderBy: { createdAt: "asc" },
            include: { attachments: { select: { id: true, fileName: true, fileUrl: true } } },
          },
        },
      })
    : null;
  if (!ticket) notFound();

  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/help">
          <ArrowLeft /> Help & Support
        </Link>
      </Button>
      <PageHeader
        icon={LifeBuoy}
        tone="blue"
        title={`#${ticket.number} ${ticket.subject}`}
        description={`Raised by ${ticket.createdByName}`}
        actions={ticket.status !== "RESOLVED" ? <CloseTicketButton ticketId={ticket.id} /> : null}
      />
      <StatusBadge status={ticket.status} label={TICKET_STATUS_LABELS[ticket.status]} tone={TICKET_TONES[ticket.status]} />
      <TicketThread messages={ticket.messages} viewer="school" />
      <section className="surface p-4">
        <TicketReplyForm ticketId={ticket.id} side="school" />
        {ticket.status === "RESOLVED" ? <p className="mt-2 text-xs text-muted-foreground">Replying reopens the ticket.</p> : null}
      </section>
    </div>
  );
}
