import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AttachmentUploader } from "@/components/shared/attachment-uploader";
import { Pencil, Megaphone } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";

const AUDIENCE_LABELS: Record<string, string> = {
  SCHOOL: "Entire School",
  TEACHERS: "Teachers",
  STAFF: "All Staff",
  PARENTS: "Parents",
  STUDENTS: "Students",
  CLASS: "Class",
};

export default async function NoticeDetailPage({ params }: PageProps<"/notices/[id]">) {
  const session = await requirePermission("notices.view");
  if (!session.schoolId) return null;
  const { id } = await params;

  const notice = await prisma.notice.findFirst({
    where: { id, schoolId: session.schoolId },
    include: { audiences: { include: { class: true } }, attachments: true, createdBy: true },
  });
  if (!notice) notFound();

  const canManage = roleCan(session, "notices.manage");

  return (
    <div>
      <PageHeader icon={Megaphone} tone="blue"
        title={notice.title}
        description={`Published ${notice.publishDate.toLocaleDateString("en-IN")}${notice.expiryDate ? ` · Expires ${notice.expiryDate.toLocaleDateString("en-IN")}` : ""}`}
        actions={
          canManage ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/notices/${notice.id}/edit`}>
                <Pencil className="h-4 w-4" /> Edit
              </Link>
            </Button>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={notice.priority} />
            {notice.audiences.map((a) => (
              <Badge key={a.id} variant="secondary">
                {a.audienceType === "CLASS" && a.class ? a.class.name : AUDIENCE_LABELS[a.audienceType]}
              </Badge>
            ))}
          </div>
          <p className="max-w-3xl text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-pretty text-foreground/90 [overflow-wrap:anywhere]">{notice.description}</p>
          <p className="text-xs text-muted-foreground">Posted by {notice.createdBy.email}</p>
        </CardContent>
      </Card>

      <div className="mt-4">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Attachments</h2>
        <AttachmentUploader
          ownerType="notice"
          ownerId={notice.id}
          canManage={canManage}
          attachments={notice.attachments.map((a) => ({ id: a.id, fileName: a.fileName, fileUrl: a.fileUrl, fileSize: a.fileSize }))}
        />
      </div>
    </div>
  );
}
