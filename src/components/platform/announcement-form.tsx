"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarClock, Send } from "lucide-react";
import { cancelScheduledAnnouncement, createPlatformAnnouncement } from "@/actions/platform-admin";
import type { AnnouncementInput } from "@/lib/validations/platform";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { fromIstInput } from "@/lib/ist";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Values = Omit<AnnouncementInput, "schoolIds" | "scheduledFor"> & { sendAt: string };

const EMPTY: Values = { title: "", body: "", audience: "ADMINS", plan: "ALL", bannerUntil: "", sendAt: "" };

/**
 * New platform announcement. With `schoolIds` (from a bulk selection on the
 * Schools page) it goes to those schools only and the plan filter is hidden.
 */
export function AnnouncementForm({ schoolIds, onSent }: { schoolIds?: string[]; onSent?: () => void }) {
  const [values, setValues] = useState<Values>(EMPTY);
  const [isPending, startTransition] = useTransition();
  const targeted = !!schoolIds?.length;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const sendAt = fromIstInput(values.sendAt);
    if (values.sendAt && !sendAt) return void toast.error("Enter a valid send time.");
    startTransition(async () => {
      const { sendAt: _sendAt, ...rest } = values;
      const result = await createPlatformAnnouncement({
        ...rest,
        plan: targeted ? "ALL" : values.plan,
        schoolIds: targeted ? schoolIds : undefined,
        scheduledFor: sendAt ? sendAt.toISOString() : "",
      });
      if (result.error) return void toast.error(result.error);
      toast.success(result.success);
      setValues(EMPTY);
      onSent?.();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="ann-title">Title</Label>
        <Input id="ann-title" value={values.title} onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))} placeholder="e.g. Scheduled maintenance on Sunday" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ann-body">Message</Label>
        <Textarea id="ann-body" rows={4} value={values.body} onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <div className="space-y-2">
          <Label htmlFor="ann-audience">Send to</Label>
          <select id="ann-audience" className={SELECT_CLASS} value={values.audience} onChange={(e) => setValues((v) => ({ ...v, audience: e.target.value as Values["audience"] }))}>
            <option value="ADMINS">School Admins, Principals and Vice Principals</option>
            <option value="ALL_STAFF">All staff</option>
          </select>
        </div>
        {targeted ? (
          <p className="self-end text-sm text-muted-foreground">
            In the {schoolIds!.length} selected school{schoolIds!.length === 1 ? "" : "s"}.
          </p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="ann-plan">Schools</Label>
            <select id="ann-plan" className={SELECT_CLASS} value={values.plan} onChange={(e) => setValues((v) => ({ ...v, plan: e.target.value as Values["plan"] }))}>
              <option value="ALL">Every active school</option>
              {SCHOOL_PLANS.map((p) => (
                <option key={p} value={p}>
                  Only {PLAN_LABELS[p]} plan schools
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <div className="space-y-2">
          <Label htmlFor="ann-send-at">Send later (optional, Indian time)</Label>
          <Input id="ann-send-at" type="datetime-local" className="max-w-60" value={values.sendAt} onChange={(e) => setValues((v) => ({ ...v, sendAt: e.target.value }))} />
          <p className="text-xs text-muted-foreground">Leave empty to send now. Scheduled ones go out within a few minutes of the time.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ann-banner">Also show as a banner until (optional)</Label>
          <Input id="ann-banner" type="date" className="max-w-48" value={values.bannerUntil} onChange={(e) => setValues((v) => ({ ...v, bannerUntil: e.target.value }))} />
          <p className="text-xs text-muted-foreground">Shown at the top of every page for the audience until the end of that day. They can dismiss it.</p>
        </div>
      </div>
      <Button type="submit" size="sm" loading={isPending} className="max-sm:w-full">
        {!isPending ? values.sendAt ? <CalendarClock /> : <Send /> : null}
        {values.sendAt ? "Schedule announcement" : "Send announcement"}
      </Button>
    </form>
  );
}

export function CancelScheduledButton({ id }: { id: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      loading={isPending}
      onClick={() =>
        startTransition(async () => {
          const result = await cancelScheduledAnnouncement(id);
          if (result.error) toast.error(result.error);
          else toast.success(result.success);
        })
      }
    >
      Cancel
    </Button>
  );
}
