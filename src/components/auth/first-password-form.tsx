"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { logout } from "@/actions/auth";
import { ChangePasswordForm } from "@/components/account/change-password-form";

/** The change-password form for a first sign-in: on success it continues into the app. */
export function FirstPasswordForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <div className="space-y-6">
      <ChangePasswordForm currentLabel="Temporary password" onDone={() => router.replace("/dashboard")} />
      <p className="text-center text-sm text-muted-foreground">
        Not you?{" "}
        <button
          type="button"
          disabled={isPending}
          onClick={() => startTransition(() => logout())}
          className="font-medium text-foreground underline-offset-4 hover:underline disabled:opacity-50"
        >
          Sign out
        </button>
      </p>
    </div>
  );
}
