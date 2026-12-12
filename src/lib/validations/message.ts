import { z } from "zod";

export const sendMessageSchema = z.object({
  studentId: z.string().min(1),
  recipientId: z.string().min(1),
  body: z.string().trim().min(1, "Message cannot be empty").max(2000),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
