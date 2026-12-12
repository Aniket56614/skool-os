import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { TransportStudentImport } from "@/components/transport/transport-import";
import { ArrowLeft, Bus } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function TransportImportPage() {
  await requirePermission("transport.manage");

  return (
    <div>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/transport">
            <ArrowLeft className="h-4 w-4" /> Transport
          </Link>
        </Button>
      </div>
      <PageHeader title="Import transport students" description="Put students on routes and stops from an Excel or CSV file." icon={Bus} tone="orange" />
      <TransportStudentImport />
    </div>
  );
}
