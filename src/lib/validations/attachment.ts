import { z } from "zod";
import { uploadedFileUrl } from "./upload-url";

export const attachmentOwnerTypeSchema = z.enum(["leaveRequest", "studentLeaveRequest", "homework", "homeworkSubmission", "notice", "task"]);
export type AttachmentOwnerType = z.infer<typeof attachmentOwnerTypeSchema>;

export const createAttachmentSchema = z.object({
  ownerType: attachmentOwnerTypeSchema,
  ownerId: z.string().min(1),
  fileName: z.string().min(1).max(255),
  fileUrl: uploadedFileUrl(),
  fileKey: z.string().optional(),
  fileSize: z.number().int().nonnegative().optional(),
  mimeType: z.string().optional(),
});
export type CreateAttachmentInput = z.infer<typeof createAttachmentSchema>;
export type CreateAttachmentFormInput = z.input<typeof createAttachmentSchema>;

export const deleteAttachmentSchema = z.object({ id: z.string().min(1) });
export type DeleteAttachmentInput = z.infer<typeof deleteAttachmentSchema>;

/** A file already uploaded to UploadThing, sent along with the form that owns it (e.g. a leave request). */
export const pendingAttachmentSchema = z.object({
  fileName: z.string().min(1).max(255),
  fileUrl: uploadedFileUrl(),
  fileKey: z.string().optional(),
  fileSize: z.number().int().nonnegative().optional(),
});
export type PendingAttachment = z.infer<typeof pendingAttachmentSchema>;
