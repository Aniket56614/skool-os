import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { TrialRequestForm } from "@/components/auth/trial-request-form";

type Props = { searchParams: Promise<{ type?: string }> };

// "Book a demo" links here with ?type=demo: same form, demo wording, and the request is saved marked as a demo.
export async function generateMetadata({ searchParams }: Props) {
  const { type } = await searchParams;
  return { title: type === "demo" ? "Book a demo" : "Request a free trial" };
}

export default async function RequestTrialPage({ searchParams }: Props) {
  const { type } = await searchParams;
  const kind = type === "demo" ? "demo" : "trial";

  return (
    <AuthShell>
      <Link
        href="/"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Back to home
      </Link>
      <div className="mb-6 space-y-1.5 [@media(max-height:760px)]:mb-4">
        <h1 className="text-title">{kind === "demo" ? "Book a demo" : "Try Skool OS free"}</h1>
        <p className="text-sm text-muted-foreground">
          {kind === "demo"
            ? "Tell us about your school. We'll get in touch to set a time and walk you through Skool OS, with your school in mind."
            : "Tell us about your school. We'll set up a trial and email you your sign-in, usually within a working day."}
        </p>
      </div>
      <TrialRequestForm kind={kind} />
      <p className="mt-5 text-center text-xs text-muted-foreground">
        {kind === "demo" ? (
          <>
            Rather try it yourself?{" "}
            <Link href="/request-trial" className="font-medium text-foreground underline-offset-4 hover:underline">
              Request a free trial
            </Link>
          </>
        ) : (
          <>
            Want a walkthrough first?{" "}
            <Link href="/request-trial?type=demo" className="font-medium text-foreground underline-offset-4 hover:underline">
              Book a demo
            </Link>
          </>
        )}
      </p>
    </AuthShell>
  );
}
