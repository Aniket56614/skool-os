"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { SchoolPlan } from "@prisma/client";
import { updateSchoolSubscription } from "@/actions/platform-admin";
import { GATED_MODULES, PLAN_LABELS, PLAN_LIMITS, SCHOOL_PLANS, planIncludes } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export type SubscriptionInitial = {
  plan: SchoolPlan;
  planExpiresOn: string;
  planIsTrial: boolean;
  /** Gated module keys the school has today (plan + extras − disabled), ignoring expiry. */
  modules: string[];
  maxStudents: number | null;
  maxStaff: number | null;
  maxStorageMb: number | null;
};

const planModules = (plan: SchoolPlan) => GATED_MODULES.filter((m) => planIncludes(plan, m.plan)).map((m) => m.key);
const limitText = (n: number | null) => (n === null ? "unlimited" : n.toLocaleString("en-IN"));

export function SchoolSubscriptionForm({ schoolId, initial }: { schoolId: string; initial: SubscriptionInitial }) {
  const [plan, setPlan] = useState(initial.plan);
  const [expiresOn, setExpiresOn] = useState(initial.planExpiresOn);
  const [isTrial, setIsTrial] = useState(initial.planIsTrial);
  const [modules, setModules] = useState(new Set(initial.modules));
  const [maxStudents, setMaxStudents] = useState(initial.maxStudents?.toString() ?? "");
  const [maxStaff, setMaxStaff] = useState(initial.maxStaff?.toString() ?? "");
  const [maxStorage, setMaxStorage] = useState(initial.maxStorageMb?.toString() ?? "");
  const [isPending, startTransition] = useTransition();

  // Switching plan resets the module ticks to that plan's set; overrides are then made on top.
  function changePlan(next: SchoolPlan) {
    setPlan(next);
    setModules(new Set(planModules(next)));
  }

  function toggle(key: string, on: boolean) {
    setModules((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const toLimit = (v: string) => (v.trim() ? Number(v) : null);
    startTransition(async () => {
      const result = await updateSchoolSubscription(schoolId, {
        plan,
        planExpiresOn: expiresOn,
        planIsTrial: isTrial,
        modules: [...modules],
        maxStudents: toLimit(maxStudents),
        maxStaff: toLimit(maxStaff),
        maxStorageMb: toLimit(maxStorage),
      });
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  const inPlan = new Set(planModules(plan));

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="sub-plan">Plan</Label>
          <select id="sub-plan" value={plan} onChange={(e) => changePlan(e.target.value as SchoolPlan)} className={SELECT_CLASS}>
            {SCHOOL_PLANS.map((p) => (
              <option key={p} value={p}>
                {PLAN_LABELS[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="sub-expires">Plan ends on</Label>
          <Input id="sub-expires" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          <p className="text-xs text-muted-foreground">Leave empty for no end date. After it, the school drops to Basic.</p>
        </div>
        <label className="flex items-center gap-2 self-center text-sm sm:pt-2">
          <Checkbox checked={isTrial} onCheckedChange={(on) => setIsTrial(on === true)} />
          This is a trial
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Modules</legend>
        <p className="text-xs text-muted-foreground">
          Ticked modules are on for this school. Changes from the plan are marked as add-ons or removed. Core modules are always on.
        </p>
        <div className="grid grid-cols-1 gap-x-4 gap-y-2 pt-1 sm:grid-cols-2 lg:grid-cols-3">
          {GATED_MODULES.map((m) => {
            const on = modules.has(m.key);
            const note = on && !inPlan.has(m.key) ? "add-on" : !on && inPlan.has(m.key) ? "removed" : null;
            return (
              <label key={m.key} className="flex items-center gap-2 text-sm">
                <Checkbox checked={on} onCheckedChange={(v) => toggle(m.key, v === true)} />
                <span>{m.label}</span>
                {note ? <span className="text-xs text-muted-foreground">· {note}</span> : null}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="sub-students">Max active students</Label>
          <Input id="sub-students" type="number" min={1} inputMode="numeric" value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder={`Plan default: ${limitText(PLAN_LIMITS[plan].students)}`} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="sub-staff">Max active staff</Label>
          <Input id="sub-staff" type="number" min={1} inputMode="numeric" value={maxStaff} onChange={(e) => setMaxStaff(e.target.value)} placeholder={`Plan default: ${limitText(PLAN_LIMITS[plan].staff)}`} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="sub-storage">File storage (MB)</Label>
          <Input id="sub-storage" type="number" min={1} inputMode="numeric" value={maxStorage} onChange={(e) => setMaxStorage(e.target.value)} placeholder={`Plan default: ${limitText(PLAN_LIMITS[plan].storageMb)}`} />
        </div>
      </div>

      <Button type="submit" size="sm" loading={isPending}>
        Save plan settings
      </Button>
    </form>
  );
}
