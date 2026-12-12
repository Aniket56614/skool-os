import { redirect } from "next/navigation";

/** Received requests now live on the main Leave page; keep old links working. */
export default function LeaveApprovalsPage() {
  redirect("/leave");
}
