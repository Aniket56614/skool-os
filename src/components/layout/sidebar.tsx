"use client";

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { activeNavHref, navGroupsForRole, type NavBadgeKey, type NavItem } from "@/lib/nav";
import type { UserRole } from "@prisma/client";
import { ChevronRight, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { SkoolMark } from "@/components/brand/skool-logo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useShell, usePlanRoleCan } from "./shell-context";
import { Kbd } from "./kbd";

export type NavBadges = Partial<Record<NavBadgeKey, number>>;

/** Tablet widths always get the icon rail, whatever the saved preference. */
const TABLET_QUERY = "(min-width: 48rem) and (max-width: 63.98rem)";

/** Groups the user explicitly opened or closed; anything absent falls back to the default. */
const GROUPS_STORAGE_KEY = "sidebar-groups";
/** Open by default. Every other group starts folded unless it holds the current page. */
const DEFAULT_OPEN_GROUPS = new Set(["Overview", "Schools", "Revenue", "Support", "System"]);
const GROUPS_EVENT = "sidebar-groups-change";
/** Menus with this many groups or fewer always show every group open. */
const MAX_UNFOLDABLE_GROUPS = 3;

// Folded groups live in localStorage (a per-browser convenience); the server
// renders the defaults and the saved state takes over after hydration.
function readGroupPrefs() {
  try {
    return localStorage.getItem(GROUPS_STORAGE_KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

function subscribeGroupPrefs(onChange: () => void) {
  window.addEventListener(GROUPS_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(GROUPS_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function useGroupPrefs() {
  const raw = useSyncExternalStore(subscribeGroupPrefs, readGroupPrefs, () => "{}");
  const prefs = useMemo<Record<string, boolean>>(() => {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }, [raw]);
  const setGroupOpen = (name: string, open: boolean) => {
    try {
      localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify({ ...prefs, [name]: open }));
    } catch {}
    window.dispatchEvent(new Event(GROUPS_EVENT));
  };
  return [prefs, setGroupOpen] as const;
}

/**
 * The navigation list itself — shared by the desktop sidebar and the mobile
 * drawer. A single highlight element slides between items (rather than each
 * item painting its own background) so the active state animates.
 *
 * `responsiveRail` (desktop sidebar only) hides labels with CSS between md
 * and lg, so tablet widths render as a rail even before hydration.
 */
export function SidebarNav({
  role,
  badges,
  collapsed = false,
  responsiveRail = false,
  onNavigate,
}: {
  role: UserRole;
  badges: NavBadges;
  collapsed?: boolean;
  responsiveRail?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const roleCan = usePlanRoleCan();
  const groups = navGroupsForRole(role, roleCan);
  const allItems = groups.flatMap((g) => g.items);
  const activeHref = activeNavHref(allItems, pathname, searchParams);
  const [groupPrefs, setGroupOpen] = useGroupPrefs();

  const containerRef = useRef<HTMLDivElement>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(null);
  const [animate, setAnimate] = useState(false);

  // Measure the active link and slide the highlight to it; re-measure when
  // the list resizes (collapse, groups folding, fonts loading, window resize).
  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = () => {
      const el = activeHref ? linkRefs.current.get(activeHref) : undefined;
      setIndicator(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
    };
    measure();
    // Only animate moves after the first placement, never the initial paint.
    const frame = requestAnimationFrame(() => setAnimate(true));
    const ro = container && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (container) ro?.observe(container);
    return () => {
      cancelAnimationFrame(frame);
      ro?.disconnect();
    };
  }, [activeHref, collapsed]);

  function onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const links = Array.from(e.currentTarget.querySelectorAll<HTMLAnchorElement>("a[data-nav-link]")).filter(
      (a) => !a.closest("[inert]")
    );
    const idx = links.indexOf(document.activeElement as HTMLAnchorElement);
    let next = idx;
    if (e.key === "ArrowDown") next = idx < 0 ? 0 : Math.min(links.length - 1, idx + 1);
    if (e.key === "ArrowUp") next = idx < 0 ? 0 : Math.max(0, idx - 1);
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = links.length - 1;
    e.preventDefault();
    links[next]?.focus();
  }

  const railOnly = responsiveRail && !collapsed;

  return (
    <nav aria-label="Main navigation" onKeyDown={onKeyDown} className="scrollbar-none flex-1 overflow-x-hidden overflow-y-auto px-3 py-3">
      <div ref={containerRef} className="relative">
        {/* The current page: a neutral surface and a short leading-edge marker. */}
        {indicator ? (
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 rounded-lg bg-sidebar-accent",
              animate && "transition-[transform,height] duration-200 ease-snappy"
            )}
            style={{ transform: `translateY(${indicator.top}px)`, height: indicator.height }}
          >
            <span className="absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-sidebar-primary" />
          </div>
        ) : null}

        {groups.map((group, gi) => {
          const hasActive = group.items.some((item) => item.href === activeHref);
          // A short menu never folds — folding it only empties the sidebar.
          const foldable = groups.length > MAX_UNFOLDABLE_GROUPS && !hasActive;
          // The rail shows every icon, and the current page's group never folds away.
          const open = collapsed || !foldable || (groupPrefs[group.name] ?? DEFAULT_OPEN_GROUPS.has(group.name));
          const listId = `nav-group-${group.name.toLowerCase()}`;
          return (
            <div key={group.name} className={cn(gi > 0 && (collapsed ? "mt-4" : "mt-3"), gi > 0 && railOnly && "md:max-lg:mt-4")}>
              <div className="mb-0.5 flex h-7 items-center">
                {collapsed ? (
                  <span aria-hidden className="mx-auto h-px w-4 bg-sidebar-border" />
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setGroupOpen(group.name, !open)}
                      disabled={!foldable}
                      aria-expanded={open}
                      aria-controls={listId}
                      className={cn(
                        "flex h-7 w-full items-center gap-1 rounded-md px-2.5 text-[0.6875rem] font-semibold tracking-[0.06em] text-subtle-foreground uppercase outline-none transition-colors duration-150",
                        "hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring/60 disabled:cursor-default disabled:hover:text-subtle-foreground",
                        railOnly && "md:max-lg:hidden"
                      )}
                    >
                      <span className="truncate">{group.name}</span>
                      {foldable ? (
                        <ChevronRight
                          aria-hidden
                          className={cn("ml-auto size-3.5 shrink-0 transition-transform duration-200 ease-snappy", open && "rotate-90")}
                          strokeWidth={2}
                        />
                      ) : null}
                    </button>
                    {railOnly ? <span aria-hidden className="mx-auto hidden h-px w-4 bg-sidebar-border md:max-lg:block" /> : null}
                  </>
                )}
              </div>
              {/* Grid rows 0fr ↔ 1fr animates the fold without measuring heights. */}
              <div
                id={listId}
                inert={!open}
                className={cn(
                  "grid transition-[grid-template-rows] duration-200 ease-snappy",
                  open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                  railOnly && "md:max-lg:grid-rows-[1fr]"
                )}
              >
                <ul className="min-h-0 space-y-0.5 overflow-hidden">
                  {group.items.map((item) => (
                    <li key={`${item.href}-${item.label}`}>
                      <NavLink
                        item={item}
                        active={item.href === activeHref}
                        collapsed={collapsed}
                        railOnly={railOnly}
                        count={item.badge ? badges[item.badge] ?? 0 : 0}
                        onNavigate={onNavigate}
                        refCallback={(el) => {
                          if (el) linkRefs.current.set(item.href, el);
                          else linkRefs.current.delete(item.href);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

function NavLink({
  item,
  active,
  collapsed,
  railOnly,
  count,
  onNavigate,
  refCallback,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  /** Expanded markup that CSS turns into a rail at tablet widths. */
  railOnly: boolean;
  count: number;
  onNavigate?: () => void;
  refCallback: (el: HTMLAnchorElement | null) => void;
}) {
  const Icon = item.icon;
  const urgent = item.badge === "alerts";
  const link = (
    <Link
      ref={refCallback}
      href={item.href}
      data-nav-link
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "group/nav relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm outline-none",
        "transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-sidebar-ring/60",
        active
          ? "font-medium text-sidebar-accent-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        collapsed && "justify-center px-0",
        railOnly && "md:max-lg:justify-center md:max-lg:px-0"
      )}
    >
      {/* The active icon echoes the sidebar's quiet accent. */}
      <Icon
        className={cn(
          "size-4 shrink-0 transition-colors duration-150 ease-snappy",
          active ? "text-sidebar-primary" : "text-subtle-foreground group-hover/nav:text-sidebar-primary"
        )}
        strokeWidth={1.75}
      />
      {!collapsed ? <span className={cn("truncate", railOnly && "md:max-lg:sr-only")}>{item.label}</span> : null}
      {count > 0 ? (
        <>
          {/* Rail: a dot. Expanded: the count. */}
          <span
            aria-hidden
            className={cn(
              "absolute top-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-sidebar",
              urgent ? "bg-rose" : "bg-primary",
              collapsed ? "block" : railOnly ? "hidden md:max-lg:block" : "hidden"
            )}
          />
          {!collapsed ? (
            <span
              className={cn(
                "ml-auto flex h-4.5 min-w-4.5 items-center justify-center rounded px-1 text-[0.6875rem] font-medium tabular-nums",
                urgent ? "bg-rose/15 text-rose" : "bg-sidebar-accent text-sidebar-foreground",
                railOnly && "md:max-lg:hidden"
              )}
            >
              {count > 99 ? "99+" : count}
            </span>
          ) : null}
          <span className="sr-only">({count} pending)</span>
        </>
      ) : null}
    </Link>
  );

  if (!collapsed) return link;

  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipContent side="right" sideOffset={10}>
        {item.label}
        {count > 0 ? <span className="ml-1 opacity-70">· {count}</span> : null}
        {item.shortcut ? <Kbd keys={item.shortcut} className="ml-1" inverted /> : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function Sidebar({
  role,
  schoolName,
  subtitle,
  badges,
}: {
  role: UserRole;
  schoolName: string;
  subtitle: string | null;
  badges: NavBadges;
}) {
  const { collapsed: savedCollapsed, toggleCollapsed } = useShell();
  const isTablet = useMediaQuery(TABLET_QUERY);
  // After hydration, tablets switch to the real rail (tooltips, aria-labels);
  // before it, CSS alone renders the expanded markup as a rail.
  const collapsed = savedCollapsed || isTablet;

  return (
    <aside
      aria-label="Sidebar"
      data-collapsed={collapsed || undefined}
      className={cn(
        "app-sidebar sticky top-0 z-(--z-sidebar) hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-snappy md:flex print:hidden",
        collapsed ? "w-16" : "w-16 lg:w-64"
      )}
    >
      <div className={cn("shrink-0 px-3 pt-3 pb-2", collapsed ? "px-2" : "md:max-lg:px-2")}>
        <Link
          href="/dashboard"
          aria-label={collapsed ? `${schoolName}: home` : undefined}
          className={cn(
            "group/brand flex h-12 items-center gap-3 rounded-xl px-2 outline-none transition-colors duration-150 hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring/60",
            collapsed ? "justify-center px-0" : "md:max-lg:justify-center md:max-lg:px-0"
          )}
        >
          <SkoolMark className="size-8" />
          {!collapsed ? (
            <div className="min-w-0 leading-tight md:max-lg:hidden">
              <p className="truncate font-heading text-[0.9375rem] font-semibold tracking-[-0.01em] text-sidebar-accent-foreground">{schoolName}</p>
              {subtitle ? <p className="mt-0.5 truncate text-xs text-subtle-foreground">{subtitle}</p> : null}
            </div>
          ) : null}
        </Link>
        <div aria-hidden className="mx-1 mt-2 h-px bg-sidebar-border" />
      </div>

      <SidebarNav role={role} badges={badges} collapsed={collapsed} responsiveRail />

      {/* Collapse control — tablets are always a rail, so it only shows from lg. */}
      <div className="hidden shrink-0 border-t border-sidebar-border px-3 py-2.5 lg:block">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
                className={cn(
                  "group/nav flex h-9 w-full items-center gap-3 rounded-lg px-3 text-sm text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring/60 [&_svg]:transition-[color,rotate,scale] [&_svg]:duration-300 [&_svg]:ease-snappy hover:[&_svg]:scale-110 hover:[&_svg]:text-sidebar-primary",
                  collapsed && "justify-center px-0"
                )}
              />
            }
          >
            {collapsed ? <PanelLeftOpen className="size-4" strokeWidth={1.75} /> : <PanelLeftClose className="size-4" strokeWidth={1.75} />}
            {!collapsed ? (
              <>
                <span>Collapse</span>
                <Kbd keys={["Ctrl", "B"]} className="ml-auto" />
              </>
            ) : null}
          </TooltipTrigger>
          {collapsed ? (
            <TooltipContent side="right" sideOffset={10}>
              Expand sidebar <Kbd keys={["Ctrl", "B"]} className="ml-1" inverted />
            </TooltipContent>
          ) : null}
        </Tooltip>
      </div>
    </aside>
  );
}
