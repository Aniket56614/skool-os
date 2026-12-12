"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { SchoolPlan } from "@prisma/client";
import { setSchoolPlan } from "@/actions/platform";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";

export function SchoolPlanSelect({ schoolId, schoolName, plan }: { schoolId: string; schoolName: string; plan: SchoolPlan }) {
  const [isPending, startTransition] = useTransition();

  function handleChange(next: SchoolPlan) {
    startTransition(async () => {
      const result = await setSchoolPlan(schoolId, next);
      if (result.error) toast.error(result.error);
      else toast.success(`${schoolName} is now on the ${PLAN_LABELS[next]} plan.`);
    });
  }

  return (
    <select
      aria-label={`Plan for ${schoolName}`}
      value={plan}
      disabled={isPending}
      onChange={(e) => handleChange(e.target.value as SchoolPlan)}
      className="h-8 w-full max-w-44 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
    >
      {SCHOOL_PLANS.map((p) => (
        <option key={p} value={p}>
          {PLAN_LABELS[p]}
        </option>
      ))}
    </select>
  );
}
