import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "loans", label: "Loans", href: "/library" },
  { key: "books", label: "Books", href: "/library/books" },
  { key: "sections", label: "Sections", href: "/library/sections" },
] as const;

export function LibraryTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="mb-6 flex flex-wrap gap-1 border-b">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cn(
            "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors",
            active === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
