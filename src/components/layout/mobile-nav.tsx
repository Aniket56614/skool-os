"use client";

import { useTransition } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { UserRole } from "@prisma/client";
import { LayoutGrid, LogOut, Settings, X } from "lucide-react";
import { logout } from "@/actions/auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { activeNavHref, mobileTabsForRole, navGroupsForRole, navItemsForRole, type NavItem } from "@/lib/nav";
import { quickActionsForRole } from "@/lib/quick-actions";
import { toneClass } from "@/lib/tones";
import { cn } from "@/lib/utils";
import type { NavBadges } from "./sidebar";
import { useShell, usePlanRoleCan } from "./shell-context";
import { initials } from "./user-menu";

/*
 * Phone navigation (below md): a bottom tab bar with the role's four most-used
 * places plus "Menu", which opens a sheet holding everything else — account,
 * create actions, the remaining sections and sign-out. The topbar stays light.
 */

function useActiveHref(role: UserRole) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const roleCan = usePlanRoleCan();
  return activeNavHref(navItemsForRole(role, roleCan), pathname, searchParams);
}

function badgeCount(item: NavItem, badges: NavBadges) {
  return item.badge ? badges[item.badge] ?? 0 : 0;
}

function CountBubble({ count, urgent }: { count: number; urgent?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] leading-none font-semibold tabular-nums",
        urgent ? "bg-rose text-background" : "bg-primary text-primary-foreground"
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** The active pill grows out from the icon's centre rather than blinking on. */
function Pill({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <span className="relative flex h-8 w-16 items-center justify-center">
      <span
        aria-hidden
        className={cn(
          "absolute inset-0 rounded-full bg-primary/16 transition-[opacity,scale] duration-250 ease-snappy",
          active ? "scale-100 opacity-100" : "scale-x-50 opacity-0"
        )}
      />
      {children}
    </span>
  );
}

export function MobileTabBar({ role, badges }: { role: UserRole; badges: NavBadges }) {
  const { mobileNavOpen, setMobileNavOpen } = useShell();
  const activeHref = useActiveHref(role);
  const roleCan = usePlanRoleCan();
  const tabs = mobileTabsForRole(role, roleCan);
  const onTab = tabs.some((t) => t.href === activeHref);
  const menuActive = mobileNavOpen || (!!activeHref && !onTab);
  const menuHasUpdates = navGroupsForRole(role, roleCan)
    .flatMap((g) => g.items)
    .some((i) => !tabs.some((t) => t.href === i.href) && badgeCount(i, badges) > 0);

  const cell =
    "group/tab flex h-full w-full flex-col items-center justify-center gap-1 text-[0.6875rem] outline-none min-[23rem]:text-xs transition-colors duration-150 focus-visible:text-foreground";
  const iconCls = "relative z-10 size-[1.375rem] transition-transform duration-200 ease-snappy group-active/tab:scale-90";

  return (
    <nav
      id="mobile-tabbar"
      aria-label="Primary"
      className="app-mobile-nav fixed inset-x-0 bottom-0 z-(--z-bottom-nav) border-t bg-sidebar/94 pb-[env(safe-area-inset-bottom)] shadow-card backdrop-blur-xl md:hidden print:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-lg grid-cols-5 px-0.5 pt-0.5">
        {tabs.map((tab) => {
          const active = tab.href === activeHref;
          const count = badgeCount(tab, badges);
          const Icon = tab.icon;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(cell, active ? "font-semibold text-foreground" : "font-medium text-muted-foreground")}
              >
                <Pill active={active}>
                  <Icon className={cn(iconCls, active && "text-primary")} strokeWidth={active ? 2.1 : 1.7} />
                  {count > 0 ? (
                    <span className="absolute -top-1 right-2 z-20">
                      <CountBubble count={count} urgent={tab.badge === "alerts"} />
                    </span>
                  ) : null}
                </Pill>
                <span className="max-w-full truncate px-0.5 tracking-[-0.005em]">{tab.label}</span>
                {count > 0 ? <span className="sr-only">({count} pending)</span> : null}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={mobileNavOpen}
            aria-label={menuHasUpdates ? "Menu, has updates" : "Menu"}
            className={cn(cell, menuActive ? "font-semibold text-foreground" : "font-medium text-muted-foreground")}
          >
            <Pill active={menuActive}>
              <LayoutGrid className={cn(iconCls, menuActive && "text-primary")} strokeWidth={menuActive ? 2.1 : 1.7} />
              {menuHasUpdates ? <span aria-hidden className="absolute top-0.5 right-4 z-20 size-2 rounded-full bg-primary ring-2 ring-sidebar" /> : null}
            </Pill>
            <span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 px-1 text-xs font-semibold tracking-wide text-subtle-foreground uppercase">{children}</h3>;
}

export function MobileMenuSheet({
  role,
  badges,
  schoolName,
  userName,
  photoUrl,
  roleLabel,
}: {
  role: UserRole;
  badges: NavBadges;
  schoolName: string;
  userName: string;
  photoUrl: string | null;
  roleLabel: string;
}) {
  const { mobileNavOpen, setMobileNavOpen } = useShell();
  const activeHref = useActiveHref(role);
  const [isPending, startTransition] = useTransition();
  const close = () => setMobileNavOpen(false);

  const roleCan = usePlanRoleCan();
  const tabHrefs = new Set(mobileTabsForRole(role, roleCan).map((t) => t.href));
  // One grid in sidebar order: per-group headings left many half-empty rows
  // once the tab-bar items were taken out.
  const groups = [
    {
      name: "Go to",
      items: navGroupsForRole(role, roleCan)
        .flatMap((g) => g.items)
        .filter((i) => !tabHrefs.has(i.href)),
    },
  ].filter((g) => g.items.length > 0);
  const actions = quickActionsForRole(role, roleCan);

  return (
    <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[88dvh] gap-0 p-0 md:hidden">
        {/* Who you are */}
        <div className="flex items-center gap-3 border-b px-4 py-3.5">
          <Avatar className="size-10 ring-1 ring-border">
            {photoUrl ? <AvatarImage src={photoUrl} alt="" /> : null}
            <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">{initials(userName)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 leading-tight">
            <SheetTitle className="truncate text-[0.9375rem] tracking-normal">{userName}</SheetTitle>
            <SheetDescription className="mt-0.5 truncate text-xs">
              {roleLabel} · {schoolName}
            </SheetDescription>
          </div>
          <SheetClose render={<Button variant="ghost" size="icon" className="-mr-1.5 shrink-0 rounded-full" aria-label="Close menu" />}>
            <X className="size-5" strokeWidth={1.75} />
          </SheetClose>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {/* Create — wrapping chips */}
          {actions.length > 0 ? (
            <section>
              <SectionLabel>Create</SectionLabel>
              <div className="flex flex-wrap gap-2">
                {actions.map((a) => (
                  <Link
                    key={a.id}
                    href={a.href}
                    onClick={close}
                    className="flex h-10 items-center gap-2 rounded-full border bg-card pr-3.5 pl-1.5 text-[0.8125rem] font-medium outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <span className={cn("flex size-7 items-center justify-center rounded-full bg-tone/12 text-tone", toneClass(a.tone))}>
                      <a.icon className="size-3.5" strokeWidth={2} />
                    </span>
                    {a.label}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Everything not already in the tab bar */}
          {groups.map((group) => (
            <section key={group.name}>
              <SectionLabel>{group.name}</SectionLabel>
              <ul className="grid grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const active = item.href === activeHref;
                  const count = badgeCount(item, badges);
                  const Icon = item.icon;
                  return (
                    <li key={`${item.href}-${item.label}`}>
                      <Link
                        href={item.href}
                        onClick={close}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-13 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm leading-snug font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                          active ? "border-primary/35 bg-primary/10 text-foreground" : "bg-card text-foreground/90 active:bg-accent"
                        )}
                      >
                        <Icon className={cn("size-5 shrink-0", active ? "text-primary" : "text-subtle-foreground")} strokeWidth={1.75} />
                        <span className="line-clamp-2 min-w-0 flex-1">{item.label}</span>
                        {count > 0 ? (
                          <>
                            <CountBubble count={count} urgent={item.badge === "alerts"} />
                            <span className="sr-only">({count} pending)</span>
                          </>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {/* Account */}
          <section>
            <SectionLabel>Account</SectionLabel>
            <div className="divide-y overflow-hidden rounded-xl border bg-card">
              <Link href="/account" onClick={close} className="flex h-12 items-center gap-3 px-3.5 text-sm outline-none active:bg-accent focus-visible:bg-accent">
                <Settings className="size-4.5 text-subtle-foreground" strokeWidth={1.75} />
                Account settings
              </Link>
              <button
                type="button"
                disabled={isPending}
                onClick={() => startTransition(() => logout())}
                className="flex h-12 w-full items-center gap-3 px-3.5 text-sm text-destructive outline-none active:bg-destructive/10 focus-visible:bg-destructive/10 disabled:opacity-60"
              >
                <LogOut className="size-4.5" strokeWidth={1.75} />
                {isPending ? "Signing out…" : "Log out"}
              </button>
            </div>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
