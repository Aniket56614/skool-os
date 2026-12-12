"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpCircle } from "lucide-react";
import { requestUpgrade } from "@/actions/upgrade";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceGroup } from "@/components/shared/choice-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** A plan or module the school could ask for; `hint` says what it adds. */
export type UpgradeOption = { value: string; label: string; hint?: string };

/**
 * "Request an upgrade": pick a bigger plan or one extra module, add a note,
 * send. It becomes a support ticket the platform team answers.
 */
export function UpgradeRequestButton({
  plans,
  modules,
  defaultTarget,
  label = "Request an upgrade",
  variant = "default",
}: {
  plans: UpgradeOption[];
  modules: UpgradeOption[];
  defaultTarget?: string;
  label?: string;
  variant?: "default" | "outline";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(defaultTarget ?? plans[0]?.value ?? modules[0]?.value ?? "");
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();
  if (plans.length === 0 && modules.length === 0) return null;
  const chosen = [...plans, ...modules].find((o) => o.value === target);

  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)}>
        <ArrowUpCircle /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Request an upgrade</DialogTitle>
            <DialogDescription>The platform team gets this straight away and replies on your Help &amp; Support page.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              startTransition(async () => {
                const r = await requestUpgrade({ target, note });
                if (r.error) return void toast.error(r.error);
                toast.success(r.success);
                setOpen(false);
                setNote("");
                if (r.ticketId) router.push(`/help/${r.ticketId}`);
              });
            }}
          >
            {plans.length ? (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">A bigger plan</legend>
                <ChoiceGroup label="A bigger plan" variant="cards" value={target} onChange={setTarget} choices={plans} />
              </fieldset>
            ) : null}
            {modules.length ? (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">{plans.length ? "Or just one module" : "Add a module"}</legend>
                <ChoiceGroup label="Just one module" value={target} onChange={setTarget} choices={modules.map(({ value, label }) => ({ value, label }))} />
              </fieldset>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="upgrade-note">Anything to add? (optional)</Label>
              <Textarea id="upgrade-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. We're adding 200 students next term." />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={isPending} disabled={!chosen}>
                {chosen ? `Ask for ${chosen.label}` : "Send request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
