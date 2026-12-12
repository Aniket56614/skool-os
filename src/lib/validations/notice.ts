import { z } from "zod";

export const noticeAudienceTypeSchema = z.enum(["SCHOOL", "TEACHERS", "STAFF", "PARENTS", "STUDENTS"]);

export const noticeSchema = z
  .object({
    title: z.string().trim().min(1, "Required").max(150),
    description: z.string().trim().min(1, "Required").max(3000),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
    publishDate: z.coerce.date(),
    expiryDate: z.coerce.date().optional(),
    audienceTypes: z.array(noticeAudienceTypeSchema).default([]),
    classIds: z.array(z.string()).default([]),
  })
  .refine((data) => data.audienceTypes.length > 0 || data.classIds.length > 0, {
    message: "Select at least one audience",
    path: ["audienceTypes"],
  })
  .refine((data) => !data.expiryDate || data.expiryDate >= data.publishDate, {
    message: "Expiry date must be on or after the publish date",
    path: ["expiryDate"],
  });
export type NoticeInput = z.infer<typeof noticeSchema>;
export type NoticeFormInput = z.input<typeof noticeSchema>;

export const deleteNoticeSchema = z.object({ id: z.string().min(1) });
