"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { changePasswordSchema, PASSWORD_HINT, type ChangePasswordInput } from "@/lib/validations/auth";
import { changeOwnPassword } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";

type Field = keyof ChangePasswordInput;

const FIELDS: { name: Field; label: string; autoComplete: string; hint?: string }[] = [
  { name: "currentPassword", label: "Current password", autoComplete: "current-password" },
  { name: "newPassword", label: "New password", autoComplete: "new-password", hint: PASSWORD_HINT },
  { name: "confirmPassword", label: "Confirm new password", autoComplete: "new-password" },
];

/** `onDone` runs after a successful change (the first-login page uses it to move on to the app). */
export function ChangePasswordForm({ onDone, currentLabel }: { onDone?: () => void; currentLabel?: string } = {}) {
  const [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState<Partial<Record<Field, boolean>>>({});
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema) });

  function onSubmit(data: ChangePasswordInput) {
    setError(null);
    startTransition(async () => {
      const result = await changeOwnPassword(data);
      if (result.error) setError(result.error);
      else {
        toast.success(result.success ?? "Password updated.");
        reset();
        setVisible({});
        onDone?.();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {FIELDS.map((field) => {
        const shown = !!visible[field.name];
        const message = errors[field.name]?.message;
        return (
          <div key={field.name} className="space-y-1.5">
            <Label htmlFor={field.name}>{field.name === "currentPassword" && currentLabel ? currentLabel : field.label}</Label>
            <div className="relative">
              <Input
                id={field.name}
                type={shown ? "text" : "password"}
                autoComplete={field.autoComplete}
                aria-invalid={!!message}
                className="pr-10"
                {...register(field.name)}
              />
              <button
                type="button"
                onClick={() => setVisible((v) => ({ ...v, [field.name]: !shown }))}
                aria-label={shown ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
              >
                {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {message ? (
              <p className="text-xs text-destructive">{message}</p>
            ) : field.hint ? (
              <p className="text-xs text-muted-foreground">{field.hint}</p>
            ) : null}
          </div>
        );
      })}
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
        {isPending ? "Updating…" : "Update password"}
      </Button>
    </form>
  );
}
