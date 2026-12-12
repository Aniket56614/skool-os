"use client";

import { useRouter } from "next/navigation";
import type { PlatformRole, UserRole } from "@prisma/client";
import { navItemsForRole } from "@/lib/nav";
import { quickActionsForRole } from "@/lib/quick-actions";
import { useHotkeys, type Hotkey } from "@/hooks/use-hotkeys";
import { ShellProvider, useShell, usePlanRoleCan } from "./shell-context";
import { Sidebar, type NavBadges } from "./sidebar";
import { Topbar, type NotificationItem } from "./topbar";
import { MobileMenuSheet, MobileTabBar } from "./mobile-nav";
import { CommandPalette } from "./command-palette";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { ImpersonationBanner } from "./impersonation-banner";

export type AppShellProps = {
  role: UserRole;
  /** The school's enabled module keys (null for platform users). */
  modules: string[] | null;
  platformRole: PlatformRole | null;
  /** Inside a support login: its access mode. */
  supportMode: "READ_ONLY" | "FULL_ACCESS" | null;
  schoolName: string;
  /** Second line under the school name; omitted for a school (its name is enough). */
  schoolSubtitle: string | null;
  userName: string;
  photoUrl: string | null;
  email: string;
  roleLabel: string;
  notifications: NotificationItem[];
  unreadCount: number;
  badges: NavBadges;
  /** Inside a "View As" demo session. */
  isImpersonating: boolean;
  /** Show the View As switcher (server-decided: feature flag + Super Admin). */
  canViewAs: boolean;
  initialCollapsed: boolean;
  children: React.ReactNode;
};

function GlobalHotkeys({ role }: { role: UserRole }) {
  const router = useRouter();
  const { toggleCollapsed, setPaletteOpen, setShortcutsOpen } = useShell();

  const roleCan = usePlanRoleCan();
  const hotkeys: Hotkey[] = [
    { kind: "mod", key: "K", handler: () => setPaletteOpen((o) => !o) },
    { kind: "mod", key: "B", handler: toggleCollapsed },
    { kind: "key", key: "/", handler: () => setPaletteOpen(true) },
    { kind: "key", key: "?", handler: () => setShortcutsOpen(true) },
    ...navItemsForRole(role, roleCan)
      .filter((i) => i.shortcut)
      .map<Hotkey>((i) => ({ kind: "chord", keys: i.shortcut!, handler: () => router.push(i.href) })),
    ...quickActionsForRole(role, roleCan)
      .filter((a) => a.shortcut)
      .map<Hotkey>((a) => ({ kind: "chord", keys: a.shortcut!, handler: () => router.push(a.href) })),
  ];
  useHotkeys(hotkeys);
  return null;
}

export function AppShell(props: AppShellProps) {
  const { role, schoolName, schoolSubtitle, badges, isImpersonating, userName, roleLabel } = props;
  return (
    <ShellProvider modules={props.modules} platformRole={props.platformRole} initialCollapsed={props.initialCollapsed}>
      <a
        href="#main-content"
        className="sr-only z-(--z-toast) rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <Sidebar role={role} schoolName={schoolName} subtitle={schoolSubtitle} badges={badges} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            role={role}
            schoolName={schoolName}
            userName={userName}
            email={props.email}
            photoUrl={props.photoUrl}
            roleLabel={roleLabel}
            notifications={props.notifications}
            unreadCount={props.unreadCount}
            canViewAs={props.canViewAs && !isImpersonating}
            impersonation={isImpersonating ? { name: userName, roleLabel, role, canSwitch: props.canViewAs, supportMode: props.supportMode } : null}
          />
          {isImpersonating ? (
            <ImpersonationBanner name={userName} roleLabel={roleLabel} role={role} canSwitch={props.canViewAs} supportMode={props.supportMode} />
          ) : null}
          <main id="main-content" tabIndex={-1} className="flex-1 px-4 pt-4 pb-[calc(var(--mobile-nav-h)+2rem)] outline-none md:px-6 md:pt-6 md:pb-12 lg:px-8 print:p-0">
            <div className="mx-auto w-full max-w-[1440px]">{props.children}</div>
          </main>
        </div>
      </div>
      <MobileTabBar role={role} badges={badges} />
      <MobileMenuSheet
        role={role}
        badges={badges}
        schoolName={schoolName}
        userName={userName}
        photoUrl={props.photoUrl}
        roleLabel={roleLabel}
      />
      <CommandPalette role={role} />
      <ShortcutsDialog role={role} />
      <GlobalHotkeys role={role} />
    </ShellProvider>
  );
}
