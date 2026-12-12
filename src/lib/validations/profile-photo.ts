import { z } from "zod";
import { uploadedFileUrl } from "./upload-url";

const uploadedPhotoUrl = uploadedFileUrl("Photo must be uploaded through the app.");

export const profilePhotoTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("self") }),
  z.object({ kind: z.literal("student"), id: z.string().min(1) }),
  z.object({ kind: z.literal("staff"), id: z.string().min(1) }),
]);
export type ProfilePhotoTarget = z.infer<typeof profilePhotoTargetSchema>;

export const setProfilePhotoSchema = z.object({
  target: profilePhotoTargetSchema,
  /** null removes the photo. */
  photoUrl: uploadedPhotoUrl.nullable(),
});
export type SetProfilePhotoInput = z.infer<typeof setProfilePhotoSchema>;
