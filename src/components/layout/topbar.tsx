"use client";

import { ThemeToggle } from "./theme-toggle";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronLeft, Search } from "lucide-react";
import type { UserRole } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { breadcrumbsFor, navItemsForRole } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { SearchTrigger } from "./command-palette";
import { useNamedCrumbs } from "./crumb-labels";
import { NotificationCenter, type NotificationItem } from "./notification-center";
import { QuickCreateMenu } from "./quick-create-menu";
import { UserMenu } from "./user-menu";
import { ViewAsMenu } from "./view-as-menu";
import { SkoolMark } from "@/components/brand/skool-logo";
import { ImpersonationChip, type ImpersonationInfo } from "./impersonation-banner";
import { useShell, usePlanRoleCan } from "./shell-context";

export type { NotificationItem };

/** One quiet line of context: the breadcrumb trail ending in the current page. */
function PageHeading({ role }: { role: UserRole }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const roleCan = usePlanRoleCan();
  const items = navItemsForRole(role, roleCan);
  const crumbs = useNamedCrumbs(breadcrumbsFor(items, pathname, searchParams), pathname);

  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 md:block">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={`${c.label}-${i}`} className={cn("flex min-w-0 items-center gap-1.5", !last && "shrink-0")}>
              {i > 0 ? <span aria-hidden className="text-subtle-foreground/60">/</span> : null}
              {last ? (
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {c.label}
                </span>
              ) : c.href ? (
                <Link href={c.href} className="rounded-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
                  {c.label}
                </Link>
              ) : (
                <span className="text-muted-foreground">{c.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Phone header context (the breadcrumb is hidden below md): the school name on
 * top-level pages; on nested pages, a back link to the nearest parent plus the
 * current page's name.
 */
function MobileHeading({ role, schoolName }: { role: UserRole; schoolName: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const roleCan = usePlanRoleCan();
  const crumbs = useNamedCrumbs(breadcrumbsFor(navItemsForRole(role, roleCan), pathname, searchParams), pathname);
  const parent = crumbs.slice(0, -1).findLast((c) => c.href);
  const current = crumbs.at(-1);

  if (!parent?.href || !current) {
    return (
      <>
        <SkoolMark className="size-7" />
        <span className="truncate text-[0.9375rem] font-semibold tracking-tight">{schoolName}</span>
      </>
    );
  }
  return (
    <>
      <Button variant="ghost" size="icon" className="-ml-2 shrink-0 rounded-full" aria-label={`Back to ${parent.label}`} render={<Link href={parent.href} />} nativeButton={false}>
        <ChevronLeft className="size-5" strokeWidth={1.75} />
      </Button>
      <span aria-current="page" className="truncate text-[0.9375rem] font-semibold tracking-tight">
        {current.label}
      </span>
    </>
  );
}

export function Topbar({
  role,
  schoolName,
  userName,
  email,
  photoUrl,
  roleLabel,
  notifications,
  unreadCount,
  canViewAs,
  impersonation,
}: {
  role: UserRole;
  schoolName: string;
  userName: string;
  email: string;
  photoUrl: string | null;
  roleLabel: string;
  notifications: NotificationItem[];
  unreadCount: number;
  canViewAs: boolean;
  /** Set during a "View As" session (phones show it as a chip here, not a banner). */
  impersonation: ImpersonationInfo | null;
}) {
  const { setPaletteOpen } = useShell();
  const roleCan = usePlanRoleCan();
  const settingsHref = roleCan(role, "school.viewSetup") ? "/school-setup" : "/account";

  // Phones keep only context, search and notifications here; navigation,
  // create actions and the account live in the bottom bar's Menu sheet.
  return (
    <header className="sticky top-0 z-(--z-header) border-b bg-background/92 backdrop-blur-lg md:bg-background md:backdrop-blur-none print:hidden">
      <div className="relative flex h-14 items-center gap-3 px-4 md:px-6 lg:px-8">
        {/* Left: context */}
        <div className="flex min-w-0 flex-1 items-center">
          <div className="flex min-w-0 items-center gap-2.5 md:hidden">
            <MobileHeading role={role} schoolName={schoolName} />
          </div>
          <PageHeading role={role} />
        </div>

        {/* Center: global search (⌘/Ctrl K) */}
        <div className="hidden shrink-0 lg:block lg:w-60 xl:w-72">
          <SearchTrigger platform={role === "SUPER_ADMIN"} />
        </div>

        {/* Right: actions */}
        <div className="-mr-2 flex flex-1 shrink-0 items-center justify-end gap-0.5 md:mr-0 md:gap-1">
          {impersonation ? <ImpersonationChip {...impersonation} /> : null}
          {canViewAs ? (
            <div className="md:hidden">
              <ViewAsMenu currentRole={role} className="size-10 rounded-full p-0 [&>svg:first-child]:size-5 [&>svg:not(:first-child)]:hidden [&>span]:sr-only" />
            </div>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full md:size-8 md:rounded-lg lg:hidden"
            aria-label="Search"
            aria-keyshortcuts="Control+K"
            onClick={() => setPaletteOpen(true)}
          >
            <Search className="size-5 md:size-4" strokeWidth={1.75} />
          </Button>
          <div className="hidden items-center gap-1 md:flex">
            {canViewAs ? <ViewAsMenu currentRole={role} /> : null}
            <QuickCreateMenu role={role} />
            <span aria-hidden className="mx-1 h-5 w-px bg-border" />
          </div>
          <NotificationCenter items={notifications} unreadCount={unreadCount} />
          <ThemeToggle className="ml-1" />
          <div className="hidden md:block">
            <UserMenu userName={userName} email={email} photoUrl={photoUrl} roleLabel={roleLabel} settingsHref={settingsHref} />
          </div>
        </div>
      </div>
    </header>
  );
}
