import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { BookImport, LoanImport } from "@/components/library/library-import";
import { ArrowLeft, Library } from "lucide-react";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TYPES = [
  { key: "books", label: "Books" },
  { key: "loans", label: "Books on loan" },
] as const;

export default async function LibraryImportPage({ searchParams }: PageProps<"/library/import">) {
  await requirePermission("library.manage");
  const sp = await searchParams;
  const type = sp.type === "loans" ? "loans" : "books";

  return (
    <div>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={type === "loans" ? "/library" : "/library/books"}>
            <ArrowLeft className="h-4 w-4" /> Library
          </Link>
        </Button>
      </div>
      <PageHeader title="Import library data" description="Bring an existing catalogue or issue register in from Excel or CSV." icon={Library} />
      <nav className="mb-6 flex flex-wrap gap-1 border-b">
        {TYPES.map((t) => (
          <Link
            key={t.key}
            href={`/library/import?type=${t.key}`}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              type === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {type === "loans" ? <LoanImport /> : <BookImport />}
    </div>
  );
}
