import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/guard";
import { LoginForm } from "@/components/auth/login-form";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  inactive: "Your account or school is no longer active. Contact your school admin.",
  expired: "Your session has expired. Please sign in again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const session = await getCurrentUser();
  if (session) redirect("/dashboard");
  const { next, error } = await searchParams;

  return (
    <AuthShell>
      <div className="mb-8 space-y-1.5">
        <h1 className="text-title">Welcome back</h1>
        <p className="text-sm text-muted-foreground">Sign in to your school account to continue.</p>
      </div>
      <LoginForm next={next} notice={error ? NOTICES[error] : undefined} />
      <p className="mt-8 text-center text-xs text-muted-foreground">
        Don&apos;t have an account? Your school administrator creates logins for staff, parents and students.
        <br />
        New school?{" "}
        <Link href="/request-trial" className="font-medium text-foreground underline-offset-4 hover:underline">
          Request a free trial
        </Link>
      </p>
    </AuthShell>
  );
}
