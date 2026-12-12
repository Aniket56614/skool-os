"use server";

import { revalidatePath } from "next/cache";
import { assertPermission } from "@/lib/auth/guard";
import type { ApprovalKind } from "@/lib/school-approvals";
import { reviewLeaveRequest } from "./leave";
import { reviewStudentLeaveRequest } from "./student-leave";
import { completeFeeRefund, rejectFeeRefund } from "./fees";
import { setEnquiryStage } from "./admissions";
import { reviewLessonPlan } from "./lesson-plans";
import { decideCertificateRequest, decideConcessionRequest } from "./requests";
import type { ActionResult } from "./auth";

/**
 * One entry point for every inline decision in the school Approvals inbox.
 * Each branch calls the module's own action, so its permission checks, rules,
 * audit rows and notifications apply exactly as they do on the module page.
 */
export async function decideApproval(kind: ApprovalKind, id: string, decision: "approve" | "reject", comment = ""): Promise<ActionResult> {
  const note = comment.trim();
  let result: ActionResult;
  switch (kind) {
    case "staffLeave":
      result = await reviewLeaveRequest({ id, decision: decision === "approve" ? "APPROVED" : "REJECTED", reviewComment: note || undefined });
      break;
    case "studentLeave":
      result = await reviewStudentLeaveRequest({ id, decision: decision === "approve" ? "APPROVED" : "REJECTED", reviewComment: note || undefined });
      break;
    case "refund":
      result = decision === "approve" ? await completeFeeRefund(id) : await rejectFeeRefund(id);
      break;
    case "admission":
      result = await setEnquiryStage(id, decision === "approve" ? { stage: "OFFERED" } : { stage: "LOST", lostReason: note });
      break;
    case "lessonPlan":
      result = await reviewLessonPlan(id, { decision: decision === "approve" ? "APPROVED" : "CHANGES_REQUESTED", comment: note });
      break;
    case "certificate":
      result = await decideCertificateRequest(id, decision, note);
      break;
    case "concession":
      result = await decideConcessionRequest(id, decision, note);
      break;
    default:
      return { error: "Open this one to decide on it." };
  }
  revalidatePath("/approvals");
  return result;
}

/** Approve several of the same kind at once (only kinds that need no note). */
export async function approveMany(kind: ApprovalKind, ids: string[]): Promise<ActionResult> {
  await assertPermission("approvals.view");
  if (!["staffLeave", "studentLeave", "lessonPlan"].includes(kind)) return { error: "These need to be decided one by one." };
  let ok = 0;
  const errors: string[] = [];
  for (const id of ids.slice(0, 50)) {
    const r = await decideApproval(kind, id, "approve");
    if (r.error) errors.push(r.error);
    else ok++;
  }
  if (ok === 0) return { error: errors[0] ?? "Nothing was approved." };
  return { success: `Approved ${ok}${errors.length ? `; ${errors.length} couldn't be (open them to see why)` : ""}.` };
}
