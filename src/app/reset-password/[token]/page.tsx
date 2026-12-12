import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata = { title: "Reset password" };

export default async function ResetPasswordPage({ params }: PageProps<"/reset-password/[token]">) {
  const { token } = await params;

  return (
    <AuthShell>
      <div className="mb-8 space-y-1.5">
        <h1 className="text-title">Choose a new password</h1>
        <p className="text-sm text-muted-foreground">Use at least 8 characters. You&apos;ll be signed in with it next time.</p>
      </div>
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
