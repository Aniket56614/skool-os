import Link from "next/link";
import { UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { SkoolLogo } from "@/components/brand/skool-logo";

/** Fallback for URLs outside the signed-in app (the app shell has its own). */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4 py-10">
      <SkoolLogo className="text-lg" />
      <EmptyState
        icon={UserX}
        title="This page is marked absent"
        description="It may have been moved or deleted, or the link is incomplete."
        action={
          <Button asChild size="sm">
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        }
        className="w-full max-w-md"
      />
    </main>
  );
}
