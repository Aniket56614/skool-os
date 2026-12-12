import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { userDisplayName } from "@/lib/user-display";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { MessageThread, type MessageItem } from "@/components/messages/message-thread";
import { markThreadRead } from "@/actions/messages";
import { format } from "date-fns";
import { MessageSquare } from "lucide-react";

export default async function MessageThreadPage({ params }: PageProps<"/messages/[studentId]">) {
  const session = await requirePermission("messages.view");
  if (!session.schoolId) return null;
  const { studentId } = await params;
  const schoolId = session.schoolId;

  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId },
    include: { class: true, section: { include: { classTeacher: { include: { user: true } } } } },
  });
  if (!student) notFound();

  let recipientId: string | null = null;
  let recipientName = "";

  if (session.role === "PARENT") {
    const guardian = await prisma.guardian.findFirst({
      where: { userId: session.userId, schoolId },
      include: { students: { select: { studentId: true } } },
    });
    if (!guardian?.students.some((s) => s.studentId === studentId)) notFound();

    if (student.section.classTeacher?.user) {
      recipientId = student.section.classTeacher.user.id;
      recipientName = `${student.section.classTeacher.firstName} ${student.section.classTeacher.lastName}`;
    }
  } else if (session.role === "TEACHER") {
    if (!session.staffId) notFound();
    const allowed =
      student.section.classTeacherId === session.staffId ||
      (await prisma.timetableSlot.findFirst({ where: { schoolId, sectionId: student.sectionId, staffId: session.staffId } }));
    if (!allowed) notFound();

    // Reply to whichever guardian most recently wrote in, falling back to the primary guardian.
    const lastGuardianMessage = await prisma.message.findFirst({
      where: { schoolId, studentId, senderId: { not: session.userId } },
      orderBy: { createdAt: "desc" },
    });
    if (lastGuardianMessage) {
      recipientId = lastGuardianMessage.senderId;
      recipientName = await userDisplayName(lastGuardianMessage.senderId);
    } else {
      const primaryGuardian = await prisma.studentGuardian.findFirst({
        where: { studentId, isPrimary: true },
        include: { guardian: true },
      });
      const guardianLink =
        primaryGuardian ?? (await prisma.studentGuardian.findFirst({ where: { studentId }, include: { guardian: true } }));
      if (guardianLink?.guardian.userId) {
        recipientId = guardianLink.guardian.userId;
        recipientName = `${guardianLink.guardian.firstName} ${guardianLink.guardian.lastName}`;
      }
    }
  } else {
    notFound();
  }

  const messages = await prisma.message.findMany({
    where: { schoolId, studentId, OR: [{ senderId: session.userId }, { recipientId: session.userId }] },
    orderBy: { createdAt: "asc" },
  });

  if (messages.some((m) => m.recipientId === session.userId && !m.readAt)) {
    await markThreadRead(studentId);
  }

  const senderIds = [...new Set(messages.map((m) => m.senderId).filter((id) => id !== session.userId))];
  const senderNames = new Map(await Promise.all(senderIds.map(async (id) => [id, await userDisplayName(id)] as const)));

  const items: MessageItem[] = messages.map((m) => ({
    id: m.id,
    senderName: m.senderId === session.userId ? "You" : (senderNames.get(m.senderId) ?? "Unknown"),
    body: m.body,
    createdAt: format(m.createdAt, "d MMM, h:mm a"),
    isMine: m.senderId === session.userId,
  }));

  return (
    <div>
      <PageHeader icon={MessageSquare} tone="blue"
        title={`${student.firstName} ${student.lastName}`}
        description={`${student.class.name}-${student.section.name}`}
      />
      <Card>
        <CardContent className="pt-6">
          <MessageThread studentId={studentId} recipientId={recipientId} recipientName={recipientName} messages={items} />
        </CardContent>
      </Card>
    </div>
  );
}
