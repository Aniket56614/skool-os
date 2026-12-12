"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { UserRole } from "@prisma/client";
import {
  Search,
  CornerDownLeft,
  GraduationCap,
  Users,
  Layers,
  Clock,
  Keyboard,
  Settings,
  Loader2,
  ArrowRight,
  BookOpen,
  FlaskConical,
  School,
  UserSearch,
  type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { navItemsForRole } from "@/lib/nav";
import { quickActionsForRole } from "@/lib/quick-actions";
import { toneClass, type Tone } from "@/lib/tones";
import { readRecents, pushRecent, type RecentItem } from "@/lib/recents";
import { globalSearch, type SearchHit } from "@/actions/search";
import { cn } from "@/lib/utils";
import { useShell, usePlanRoleCan } from "./shell-context";
import { Kbd } from "./kbd";

type Command = {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  icon: LucideIcon;
  tone?: Tone;
  shortcut?: string[];
  keywords?: string;
  run: () => void;
};

const KIND_ICON: Record<SearchHit["kind"] | RecentItem["kind"], { icon: LucideIcon; tone: Tone; group: string }> = {
  student: { icon: GraduationCap, tone: "blue", group: "Students" },
  staff: { icon: Users, tone: "violet", group: "Staff" },
  class: { icon: Layers, tone: "cyan", group: "Classes" },
  book: { icon: BookOpen, tone: "emerald", group: "Library books" },
  lab: { icon: FlaskConical, tone: "amber", group: "Labs" },
  school: { icon: School, tone: "blue", group: "Schools" },
  person: { icon: UserSearch, tone: "violet", group: "People" },
  page: { icon: ArrowRight, tone: "neutral", group: "Pages" },
};

function score(cmd: Command, q: string) {
  const label = cmd.label.toLowerCase();
  if (label.startsWith(q)) return 3;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  if (label.includes(q) || (cmd.keywords ?? "").toLowerCase().includes(q) || cmd.group.toLowerCase().includes(q)) return 1;
  return 0;
}

export function CommandPalette({ role }: { role: UserRole }) {
  const router = useRouter();
  const { paletteOpen, setPaletteOpen, setShortcutsOpen } = useShell();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [recents, setRecents] = useState<RecentItem[]>([]);
  const [isSearching, startSearch] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const close = () => setPaletteOpen(false);

  const roleCan = usePlanRoleCan();
  const staticCommands = useMemo<Command[]>(() => {
    const go = (href: string, title: string) => () => {
      pushRecent({ href, title, kind: "page" });
      setPaletteOpen(false);
      router.push(href);
    };
    const nav = navItemsForRole(role, roleCan).map<Command>((item) => ({
      id: `nav:${item.href}:${item.label}`,
      group: "Navigation",
      label: `Go to ${item.label}`,
      icon: item.icon,
      shortcut: item.shortcut,
      keywords: `${item.label} ${item.keywords ?? ""}`,
      run: go(item.href, item.label),
    }));
    const actions = quickActionsForRole(role, roleCan).map<Command>((a) => ({
      id: `action:${a.id}`,
      group: "Quick actions",
      label: a.label,
      subtitle: a.description,
      icon: a.icon,
      tone: a.tone,
      shortcut: a.shortcut,
      keywords: a.description,
      run: go(a.href, a.label),
    }));
    const prefs: Command[] = [
      {
        id: "shortcuts",
        group: "Preferences",
        label: "Keyboard shortcuts",
        icon: Keyboard,
        shortcut: ["?"],
        keywords: "help hotkeys",
        run: () => {
          setPaletteOpen(false);
          setShortcutsOpen(true);
        },
      },
      { id: "settings", group: "Preferences", label: "Open settings", icon: Settings, keywords: "account profile password", run: go("/account", "Account Settings") },
    ];
    return [...actions, ...nav, ...prefs];
  }, [role, roleCan, router, setPaletteOpen, setShortcutsOpen]);

  // Reset transient state each time the palette opens.
  const [wasOpen, setWasOpen] = useState(paletteOpen);
  if (paletteOpen !== wasOpen) {
    setWasOpen(paletteOpen);
    if (paletteOpen) {
      setQuery("");
      setHits([]);
      setActiveIndex(0);
      setRecents(readRecents());
    }
  }

  const q = query.trim().toLowerCase();

  // Debounced record search.
  useEffect(() => {
    if (q.length < 2) return;
    const t = setTimeout(() => {
      startSearch(async () => {
        try {
          setHits(await globalSearch(q));
        } catch {
          setHits([]);
        }
      });
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const commands = useMemo<Command[]>(() => {
    const open = (href: string, recent: RecentItem) => () => {
      pushRecent(recent);
      setPaletteOpen(false);
      router.push(href);
    };
    if (!q) {
      const recentCmds = recents.map<Command>((r) => ({
        id: `recent:${r.href}`,
        group: "Recent",
        label: r.title,
        subtitle: r.subtitle,
        icon: r.kind === "page" ? Clock : KIND_ICON[r.kind].icon,
        tone: r.kind === "page" ? undefined : KIND_ICON[r.kind].tone,
        run: open(r.href, r),
      }));
      return [...recentCmds, ...staticCommands];
    }
    const matched = staticCommands
      .map((c) => ({ c, s: score(c, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.c);
    const records = (q.length >= 2 ? hits : []).map<Command>((h) => ({
      id: `hit:${h.kind}:${h.id}`,
      group: KIND_ICON[h.kind].group,
      label: h.title,
      subtitle: h.subtitle,
      icon: KIND_ICON[h.kind].icon,
      tone: KIND_ICON[h.kind].tone,
      run: open(h.href, { href: h.href, title: h.title, subtitle: h.subtitle, kind: h.kind }),
    }));
    return [...records, ...matched];
  }, [q, hits, recents, staticCommands, router, setPaletteOpen]);

  // Group while preserving order.
  const groups = useMemo(() => {
    const map = new Map<string, Command[]>();
    for (const c of commands) map.set(c.group, [...(map.get(c.group) ?? []), c]);
    return [...map.entries()];
  }, [commands]);

  const [prevQ, setPrevQ] = useState(q);
  if (q !== prevQ) {
    setPrevQ(q);
    setActiveIndex(0);
  }
  const safeIndex = Math.min(activeIndex, Math.max(0, commands.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${safeIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [safeIndex]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % Math.max(1, commands.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + commands.length) % Math.max(1, commands.length));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(commands.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commands[safeIndex]?.run();
    }
  }

  let flatIndex = -1;

  return (
    <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
      <DialogContent
        showCloseButton={false}
        initialFocus={inputRef}
        className="top-[12vh] max-h-[76vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[640px]"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">Search pages, records and actions.</DialogDescription>

        <div className="flex items-center gap-3 border-b px-4">
          {isSearching ? (
            <Loader2 className="size-[18px] shrink-0 animate-spin text-muted-foreground" />
          ) : (
            <Search className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.75} />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded
            aria-controls={listboxId}
            aria-activedescendant={commands[safeIndex] ? `${listboxId}-${safeIndex}` : undefined}
            aria-autocomplete="list"
            placeholder={role === "SUPER_ADMIN" ? "Search schools, people, pages or actions…" : "Search students, staff, books, labs, pages or actions…"}
            className="h-14 flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-subtle-foreground"
          />
          <button type="button" onClick={close} className="hidden sm:block" aria-label="Close">
            <Kbd keys={["Esc"]} />
          </button>
        </div>

        <div ref={listRef} id={listboxId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
          {commands.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <div className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <Search className="size-5" strokeWidth={1.75} />
              </div>
              <p className="text-sm font-medium">{isSearching ? "Searching…" : `No results for “${query}”`}</p>
              <p className="text-xs text-muted-foreground">Try a name, admission number, class or page.</p>
            </div>
          ) : (
            groups.map(([group, items]) => (
              <div key={group} role="group" aria-label={group} className="mb-1.5 last:mb-0">
                <p className="text-label px-2.5 pt-2 pb-1.5">{group}</p>
                {items.map((cmd) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  const active = index === safeIndex;
                  const Icon = cmd.icon;
                  return (
                    <div
                      key={cmd.id}
                      id={`${listboxId}-${index}`}
                      role="option"
                      aria-selected={active}
                      data-index={index}
                      onMouseMove={() => activeIndex !== index && setActiveIndex(index)}
                      onClick={() => cmd.run()}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-[0.8125rem] transition-colors duration-100",
                        active ? "bg-accent text-foreground" : "text-foreground/90"
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-md",
                          cmd.tone ? cn(toneClass(cmd.tone), "bg-tone/12 text-tone") : "bg-muted text-muted-foreground"
                        )}
                      >
                        <Icon className="size-3.5" strokeWidth={2} />
                      </span>
                      <span className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="truncate font-medium">{cmd.label}</span>
                        {cmd.subtitle ? <span className="truncate text-xs text-muted-foreground">{cmd.subtitle}</span> : null}
                      </span>
                      {cmd.shortcut ? <Kbd keys={cmd.shortcut} className="hidden sm:inline-flex" /> : null}
                      {active ? <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="hidden items-center gap-4 border-t bg-surface px-4 py-2.5 text-[0.6875rem] text-subtle-foreground sm:flex">
          <span className="flex items-center gap-1.5">
            <Kbd keys={["↑", "↓"]} /> navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd keys={["↵"]} /> open
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd keys={["Esc"]} /> close
          </span>
          <span className="ml-auto">Type 2+ letters to search records</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const noopSubscribe = () => () => {};
const isApplePlatform = () => /Mac|iPhone|iPad/i.test(navigator.userAgent);

/** The search field in the topbar that opens the palette; shows ⌘K on Apple devices, Ctrl K elsewhere. */
export function SearchTrigger({ className, platform = false }: { className?: string; platform?: boolean }) {
  const { setPaletteOpen } = useShell();
  const apple = useSyncExternalStore(noopSubscribe, isApplePlatform, () => false);
  const keys = apple ? ["⌘", "K"] : ["Ctrl", "K"];
  return (
    <button
      type="button"
      onClick={() => setPaletteOpen(true)}
      aria-label={`Search (${keys.join(" ")})`}
      aria-keyshortcuts={apple ? "Meta+K" : "Control+K"}
      className={cn(
        "group flex h-8 w-full items-center gap-2 rounded-lg border border-border/70 bg-muted/30 pr-1.5 pl-2.5 text-[0.8125rem] text-subtle-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.03)] transition-[border-color,background-color,color] duration-150 outline-none hover:border-border-strong hover:bg-muted/60 hover:text-muted-foreground focus-visible:border-ring/50 focus-visible:ring-2 focus-visible:ring-ring/25",
        className
      )}
    >
      <Search className="size-3.5 shrink-0" strokeWidth={2} />
      <span className="flex-1 truncate text-left">{platform ? "Search schools, people, pages…" : "Search students, staff, pages…"}</span>
      <Kbd keys={keys} />
    </button>
  );
}
