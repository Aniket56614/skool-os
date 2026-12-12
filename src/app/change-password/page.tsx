import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { AuthShell } from "@/components/auth/auth-shell";
import { FirstPasswordForm } from "@/components/auth/first-password-form";

export const metadata = { title: "Choose your password" };

/**
 * Where the app layout sends anyone signed in with a temporary password.
 * Lives outside the (app) group so that layout's redirect can't loop.
 */
export default async function ChangePasswordPage() {
  const session = await requireUser();
  if (!session.mustChangePassword) redirect("/dashboard");

  return (
    <AuthShell>
      <div className="mb-8 space-y-1.5">
        <h1 className="text-title">Choose your own password</h1>
        <p className="text-sm text-muted-foreground">
          You signed in with a temporary password. Replace it with one only you know before you continue.
        </p>
      </div>
      <FirstPasswordForm />
    </AuthShell>
  );
}
