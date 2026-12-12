import { z } from "zod";
import { nameSchema, optionalIndianPhoneSchema } from "./common";

/** A staff member or admin editing their own details on the Account page. Email is not editable. */
export const updateOwnProfileSchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  /** Only accepted while the account has no phone number yet (Super Admins: always). Saved as +91XXXXXXXXXX. */
  phone: optionalIndianPhoneSchema,
});
export type UpdateOwnProfileInput = z.infer<typeof updateOwnProfileSchema>;
