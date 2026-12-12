"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

import type { PlatformRole, UserRole } from "@prisma/client";
import { SIDEBAR_COOKIE } from "@/lib/shell";
import { roleCan, type Permission } from "@/lib/rbac";

type ShellState = {
  /** The school's enabled module keys (null = unrestricted); nav items for other modules are hidden. */
  modules: string[] | null;
  /** Super Admins: their platform role (hides platform pages they can't open). */
  platformRole: PlatformRole | null;
  collapsed: boolean;
  toggleCollapsed: () => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
};

const ShellContext = createContext<ShellState | null>(null);

export function ShellProvider({
  modules,
  platformRole,
  initialCollapsed,
  children,
}: {
  modules: string[] | null;
  platformRole: PlatformRole | null;
  initialCollapsed: boolean;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      // A cookie (not localStorage) so the server renders the right width
      // on the next request — no layout jump after hydration.
      document.cookie = `${SIDEBAR_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      modules,
      platformRole,
      collapsed,
      toggleCollapsed,
      mobileNavOpen,
      setMobileNavOpen,
      paletteOpen,
      setPaletteOpen,
      shortcutsOpen,
      setShortcutsOpen,
    }),
    [modules, platformRole, collapsed, toggleCollapsed, mobileNavOpen, paletteOpen, shortcutsOpen]
  );

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell() {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside <ShellProvider>");
  return ctx;
}

/** `roleCan` for the nav helpers, limited to the modules in the school's plan. */
export function usePlanRoleCan() {
  const { modules, platformRole } = useShell();
  return useCallback(
    (role: UserRole, permission: Permission) => roleCan({ role, modules, platformRole }, permission),
    [modules, platformRole]
  );
}
