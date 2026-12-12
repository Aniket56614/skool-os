import Link from "next/link";
import { Megaphone, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionCard } from "./section-heading";
import type { ExecutiveDashboardData } from "@/lib/dashboard/executive";
import { StatusBadge } from "@/components/shared/status-badge";

export function NoticesSection({ notices }: { notices: ExecutiveDashboardData["notices"] }) {
  return (
    <SectionCard
      icon={Megaphone}
      tone="orange"
      title="Important Notices"
      action={
        <Button asChild variant="ghost" size="sm">
          <Link href="/notices">
            View all <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      }
    >
      {notices.length === 0 ? (
        <EmptyState icon={Megaphone} title="No important notices" description="High-priority notices will appear here." />
      ) : (
        <ul className="space-y-3">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{n.title}</p>
                <p className="text-xs text-muted-foreground">{n.publishDate}</p>
              </div>
              <StatusBadge status={n.priority} />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
