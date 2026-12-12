import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { Button } from "@/components/ui/button";
import { PlatformHero } from "@/components/platform/page-hero";
import { RestoreSchoolForm } from "@/components/platform/restore-school-form";

const WHAT_HAPPENS = [
  { title: "All or nothing", body: "Every table goes back in one step. If anything fails, nothing is changed." },
  { title: "Comes back switched off", body: "Check the school over, then activate it from its page." },
  { title: "Logins need a new password", body: "Passwords aren't in the export. Reset the School Admin's password to let them back in." },
];

export default async function RestoreSchoolPage() {
  await requirePermission("platform.editSchools");
  return (
    <div className="max-w-3xl">
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4">
        <Link href="/platform/schools">
          <ArrowLeft /> All schools
        </Link>
      </Button>
      <PlatformHero
        title="Bring back a deleted school."
        description="Rebuild a permanently deleted school from the export ZIP downloaded from its page. Still inside the 30-day grace period? Cancel the deletion on the school's page instead."
      >
        <RestoreSchoolForm />
      </PlatformHero>

      <dl className="grid grid-cols-1 gap-6 border-t pt-6 sm:grid-cols-3">
        {WHAT_HAPPENS.map((w) => (
          <div key={w.title}>
            <dt className="text-sm font-medium">{w.title}</dt>
            <dd className="mt-1 text-[0.8125rem] text-pretty text-muted-foreground">{w.body}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
