"use client";

import { toast } from "sonner";
import { Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { UploadButton } from "@/lib/uploadthing";
import type { PendingAttachment } from "@/lib/validations/attachment";

/**
 * Optional files picked while filling in a form. They upload straight away and
 * are only linked to the record when the form is submitted.
 */
export function PendingAttachmentsField({
  files,
  onChange,
  endpoint = "attachmentUploader",
}: {
  files: PendingAttachment[];
  onChange: (files: PendingAttachment[]) => void;
  /** Support tickets upload through their own route (platform staff have no school). */
  endpoint?: "attachmentUploader" | "ticketAttachmentUploader";
}) {
  return (
    <div className="space-y-2">
      <Label>
        Attachments <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      {files.length > 0 ? (
        <ul className="space-y-1.5">
          {files.map((file) => (
            <li key={file.fileUrl} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{file.fileName}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0"
                aria-label={`Remove ${file.fileName}`}
                onClick={() => onChange(files.filter((f) => f.fileUrl !== file.fileUrl))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {files.length < 5 ? (
        <UploadButton
          endpoint={endpoint}
          appearance={{ button: "text-sm" }}
          onClientUploadComplete={(res) => {
            const uploaded = res.map((file) => ({ fileName: file.name, fileUrl: file.ufsUrl, fileKey: file.key, fileSize: file.size }));
            onChange([...files, ...uploaded].slice(0, 5));
          }}
          onUploadError={(error) => {
            toast.error(error.message);
          }}
        />
      ) : null}
    </div>
  );
}
