import { z } from "zod";

export const attendanceStatusSchema = z.enum(["PRESENT", "ABSENT", "LATE", "HALF_DAY", "LEAVE"]);

export const markStudentAttendanceSchema = z.object({
  sectionId: z.string().min(1),
  date: z.coerce.date(),
  entries: z
    .array(
      z.object({
        studentId: z.string().min(1),
        status: attendanceStatusSchema,
        remarks: z.string().trim().max(200).optional(),
      })
    )
    .min(1),
});
export type MarkStudentAttendanceInput = z.infer<typeof markStudentAttendanceSchema>;

export const markStaffAttendanceSchema = z.object({
  date: z.coerce.date(),
  entries: z
    .array(
      z.object({
        staffId: z.string().min(1),
        status: attendanceStatusSchema,
        remarks: z.string().trim().max(200).optional(),
      })
    )
    .min(1),
});
export type MarkStaffAttendanceInput = z.infer<typeof markStaffAttendanceSchema>;
