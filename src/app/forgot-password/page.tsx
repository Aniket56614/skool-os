import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { ArrowLeft } from "lucide-react";

export const metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <Link
        href="/login"
        className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Back to sign in
      </Link>
      <div className="mb-8 space-y-1.5">
        <h1 className="text-title">Reset your password</h1>
        <p className="text-sm text-muted-foreground">
          Enter the email linked to your account and we&apos;ll send you a reset link.
        </p>
      </div>
      <ForgotPasswordForm />
    </AuthShell>
  );
}
