import Link from "next/link";
import { UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";

export default function AppNotFound() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <EmptyState
        icon={UserX}
        title="This page is marked absent"
        description="It may have been moved or deleted, or the link is incomplete. Press Ctrl K to search for what you need."
        action={
          <Button asChild size="sm">
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}
