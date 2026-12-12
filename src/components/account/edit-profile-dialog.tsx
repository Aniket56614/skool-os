"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AlertCircle, Loader2, Pencil } from "lucide-react";
import { updateOwnProfileSchema, type UpdateOwnProfileInput } from "@/lib/validations/account";
import { updateOwnProfile } from "@/actions/account";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/**
 * Lets staff and admins change their name, and add a phone number while they
 * have none. Super Admins (`canChangePhone`) may also change their phone.
 */
export function EditProfileDialog({
  firstName,
  lastName,
  phone,
  canChangePhone = false,
}: {
  firstName: string;
  lastName: string;
  /** The phone already on file; when set (and not `canChangePhone`) it is shown read-only. */
  phone: string | null;
  canChangePhone?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const phoneLocked = !!phone && !canChangePhone;
  const defaultValues = { firstName, lastName, phone: canChangePhone ? (phone ?? "") : "" };
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UpdateOwnProfileInput>({ resolver: zodResolver(updateOwnProfileSchema), defaultValues });

  function onSubmit(data: UpdateOwnProfileInput) {
    setError(null);
    startTransition(async () => {
      const result = await updateOwnProfile(phoneLocked ? { ...data, phone: undefined } : data);
      if (result.error) setError(result.error);
      else {
        toast.success(result.success ?? "Details updated.");
        setOpen(false);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          reset(defaultValues);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil className="size-3.5" /> Edit
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Edit your details</DialogTitle>
            <DialogDescription>Your email can&apos;t be changed here.</DialogDescription>
          </DialogHeader>

          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="firstName">First name</Label>
              <Input id="firstName" autoComplete="given-name" aria-invalid={!!errors.firstName} {...register("firstName")} />
              {errors.firstName ? <p className="text-xs text-destructive">{errors.firstName.message}</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lastName">Last name</Label>
              <Input id="lastName" autoComplete="family-name" aria-invalid={!!errors.lastName} {...register("lastName")} />
              {errors.lastName ? <p className="text-xs text-destructive">{errors.lastName.message}</p> : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone</Label>
            {phoneLocked ? (
              <>
                <PhoneInput id="phone" value={phone ?? ""} disabled readOnly />
                <p className="text-xs text-muted-foreground">Contact your school administrator to change your phone number.</p>
              </>
            ) : (
              <>
                <PhoneInput id="phone" aria-invalid={!!errors.phone} {...register("phone")} />
                {errors.phone ? (
                  <p className="text-xs text-destructive">{errors.phone.message}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {canChangePhone ? "Optional." : "Optional. Once added, only your administrator can change it."}
                  </p>
                )}
              </>
            )}
          </div>

          <DialogFooter>
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
