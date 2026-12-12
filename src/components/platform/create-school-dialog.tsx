"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { createSchoolSchema, type CreateSchoolInput } from "@/lib/validations/platform";
import { createSchool } from "@/actions/platform";
import { PLAN_DESCRIPTIONS, PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus, Copy, AlertCircle } from "lucide-react";

/** `defaultOpen`: start open, e.g. arriving from the dashboard's "New school" button. */
export function CreateSchoolDialog({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [credentials, setCredentials] = useState<{ email: string; password: string; emailSent: boolean } | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateSchoolInput>({ resolver: zodResolver(createSchoolSchema), defaultValues: { plan: "STANDARD" } });

  function onSubmit(data: CreateSchoolInput) {
    setServerError(null);
    startTransition(async () => {
      const result = await createSchool(data);
      if ("error" in result) return setServerError(result.error);
      setCredentials({ email: result.adminEmail, password: result.tempPassword, emailSent: result.emailSent });
      reset({ plan: "STANDARD" });
    });
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button size="sm">
            <Plus className="h-4 w-4" /> New School
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Onboard a New School</DialogTitle>
            <DialogDescription>This creates the school and an initial School Admin login.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {serverError ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="space-y-2">
              <Label>School Name</Label>
              <Input {...register("schoolName")} />
              {errors.schoolName ? <p className="text-sm text-destructive">{errors.schoolName.message}</p> : null}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>City</Label>
                <Input {...register("city")} />
              </div>
              <div className="space-y-2">
                <Label>State</Label>
                <Input {...register("state")} />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Admin First Name</Label>
                <Input {...register("adminFirstName")} />
                {errors.adminFirstName ? (
                  <p className="text-sm text-destructive">{errors.adminFirstName.message}</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label>Admin Last Name</Label>
                <Input {...register("adminLastName")} />
                {errors.adminLastName ? (
                  <p className="text-sm text-destructive">{errors.adminLastName.message}</p>
                ) : null}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Admin Email</Label>
              <Input type="email" {...register("adminEmail")} />
              {errors.adminEmail ? <p className="text-sm text-destructive">{errors.adminEmail.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Admin Phone (optional)</Label>
              <PhoneInput aria-invalid={!!errors.adminPhone} {...register("adminPhone")} />
              {errors.adminPhone ? <p className="text-sm text-destructive">{errors.adminPhone.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="school-plan">Plan</Label>
              <select
                id="school-plan"
                {...register("plan")}
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {SCHOOL_PLANS.map((plan) => (
                  <option key={plan} value={plan}>
                    {PLAN_LABELS[plan]} — {PLAN_DESCRIPTIONS[plan]}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">You can change the plan at any time from the schools list.</p>
            </div>
            <DialogFooter>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Creating…" : "Create School"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!credentials} onOpenChange={(open) => !open && setCredentials(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>School created</DialogTitle>
            <DialogDescription>
              {credentials?.emailSent
                ? `Login credentials were emailed to ${credentials.email}.`
                : "The credentials email could not be sent. Share these credentials with the School Admin securely."}
            </DialogDescription>
          </DialogHeader>
          {credentials ? (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Email</span>
                <span className="font-medium">{credentials.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Temporary Password</span>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-background px-2 py-1 font-mono">{credentials.password}</code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      navigator.clipboard.writeText(credentials.password);
                      toast.success("Copied.");
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              onClick={() => {
                setCredentials(null);
                setOpen(false);
              }}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
