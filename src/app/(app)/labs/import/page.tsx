import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { EquipmentImport, LabImport } from "@/components/labs/labs-import";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function LabsImportPage({ searchParams }: PageProps<"/labs/import">) {
  const session = await requireUser();
  const isLeadership = roleCan(session, "labs.manage");
  if (!isLeadership && !roleCan(session, "labs.manageAssigned")) redirect("/dashboard?error=forbidden");

  const sp = await searchParams;
  // Only leadership decides which labs exist; in-charges import equipment for their own labs.
  const type = isLeadership && sp.type !== "equipment" ? "labs" : "equipment";
  const types = isLeadership
    ? [
        { key: "labs", label: "Labs" },
        { key: "equipment", label: "Equipment" },
      ]
    : [{ key: "equipment", label: "Equipment" }];

  return (
    <div>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/labs">
            <ArrowLeft className="h-4 w-4" /> All labs
          </Link>
        </Button>
      </div>
      <PageHeader title="Import lab data" description="Bring your labs and their equipment lists in from Excel or CSV." icon={FlaskConical} />
      {types.length > 1 ? (
        <nav className="mb-6 flex flex-wrap gap-1 border-b">
          {types.map((t) => (
            <Link
              key={t.key}
              href={`/labs/import?type=${t.key}`}
              className={cn(
                "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors",
                type === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      ) : null}
      {type === "labs" ? <LabImport /> : <EquipmentImport ownLabsOnly={!isLeadership} />}
    </div>
  );
}
