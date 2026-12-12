"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Paperclip, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UploadButton } from "@/lib/uploadthing";
import { createAttachment, deleteAttachment } from "@/actions/attachments";
import type { AttachmentOwnerType } from "@/lib/validations/attachment";

export type AttachmentItem = {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number | null;
};

function formatSize(bytes: number | null) {
  if (!bytes) return null;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentUploader({
  ownerType,
  ownerId,
  attachments,
  canManage,
}: {
  ownerType: AttachmentOwnerType;
  ownerId: string;
  attachments: AttachmentItem[];
  canManage: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  function handleDelete(id: string) {
    setPendingDeleteId(id);
    startTransition(async () => {
      const result = await deleteAttachment({ id });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Attachment removed.");
      setPendingDeleteId(null);
    });
  }

  return (
    <div className="space-y-3">
      {attachments.length > 0 ? (
        <ul className="space-y-2">
          {attachments.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
              <a
                href={a.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="flex min-w-0 items-center gap-2 text-primary hover:underline"
              >
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{a.fileName}</span>
                {formatSize(a.fileSize) ? (
                  <span className="shrink-0 text-xs text-muted-foreground">{formatSize(a.fileSize)}</span>
                ) : null}
              </a>
              {canManage ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0"
                  disabled={isPending && pendingDeleteId === a.id}
                  onClick={() => handleDelete(a.id)}
                >
                  {isPending && pendingDeleteId === a.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <X className="h-3.5 w-3.5" />
                  )}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No attachments yet.</p>
      )}

      {canManage ? (
        <UploadButton
          endpoint="attachmentUploader"
          appearance={{
            container: "items-start",
            button:
              "h-9 w-auto rounded-lg border bg-secondary px-3.5 text-sm font-medium text-secondary-foreground after:bg-primary/40 focus-within:ring-3 focus-within:ring-ring/40",
            allowedContent: "text-xs text-subtle-foreground",
          }}
          content={{
            button: ({ ready, isUploading }) => (isUploading ? "Uploading…" : ready ? "Add files" : "Getting ready…"),
            allowedContent: "Images, PDF, Word, Excel, PowerPoint or text · up to 5 files",
          }}
          onClientUploadComplete={(res) => {
            startTransition(async () => {
              for (const file of res) {
                const result = await createAttachment({
                  ownerType,
                  ownerId,
                  fileName: file.name,
                  fileUrl: file.ufsUrl,
                  fileKey: file.key,
                  fileSize: file.size,
                });
                if (result.error) toast.error(result.error);
              }
              toast.success("Attachment uploaded.");
            });
          }}
          onUploadError={(error) => {
            toast.error(error.message);
          }}
        />
      ) : null}
    </div>
  );
}
