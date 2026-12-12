"use client";

import { useState, type ReactNode } from "react";
import {
  BookOpen,
  Building2,
  CalendarOff,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  Layers,
  Network,
  type LucideIcon,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { SETUP_SECTIONS, type SectionStatus, type SetupSection, type SetupStep } from "./setup-sections";


const SECTION_META: Record<SetupSection, { label: string; icon: LucideIcon; group: string }> = {
  profile: { label: "School profile", icon: Building2, group: "School" },
  years: { label: "Academic years", icon: CalendarRange, group: "Calendar" },
  holidays: { label: "Holidays", icon: CalendarOff, group: "Calendar" },
  classes: { label: "Classes & sections", icon: Layers, group: "Structure" },
  subjects: { label: "Subjects", icon: BookOpen, group: "Structure" },
  departments: { label: "Departments", icon: Network, group: "Structure" },
  houses: { label: "Houses", icon: Flag, group: "Structure" },
};

/**
 * School Setup's frame: a settings-style section list on the left (a sheet
 * behind one button on phones — never a sideways-scrolling tab strip), the
 * active section on the right, and — until the essentials are in place — a
 * "Finish setting up" checklist that jumps straight to each missing piece.
 * The active section is mirrored into `?tab=` so links and reloads land on it.
 */
export function SetupShell({
  initial,
  status,
  steps,
  panels,
}: {
  initial: SetupSection;
  status: Partial<Record<SetupSection, SectionStatus>>;
  /** Omit (or pass none) to hide the checklist. */
  steps?: SetupStep[];
  panels: Record<SetupSection, ReactNode>;
}) {
  const [active, setActive] = useState<SetupSection>(initial);
  const [sheetOpen, setSheetOpen] = useState(false);

  function go(section: SetupSection) {
    setActive(section);
    setSheetOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", section);
    window.history.replaceState(null, "", url);
  }

  const groups = SETUP_SECTIONS.reduce<{ name: string; items: SetupSection[] }[]>((acc, key) => {
    const group = SECTION_META[key].group;
    const last = acc.at(-1);
    if (last?.name === group) last.items.push(key);
    else acc.push({ name: group, items: [key] });
    return acc;
  }, []);

  const nav = (
    <nav aria-label="Setup sections" className="space-y-4">
      {groups.map((g) => (
        <div key={g.name}>
          <p className="text-label mb-1.5 px-2.5">{g.name}</p>
          <ul className="space-y-0.5">
            {g.items.map((key) => (
              <li key={key}>
                <NavItem section={key} status={status[key]} active={active === key} onSelect={() => go(key)} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const current = SECTION_META[active];
  const CurrentIcon = current.icon;
  const pending = steps?.filter((s) => !s.done).length ?? 0;

  return (
    <div className="space-y-5 md:space-y-6">
      {steps && pending > 0 ? <Checklist steps={steps} onGo={go} /> : null}

      <div className="grid gap-4 md:grid-cols-[13.5rem_minmax(0,1fr)] md:gap-8">
        <aside className="hidden md:block">
          <div className="sticky top-20">{nav}</div>
        </aside>

        {/* Phones: one button names the current section and opens the list. */}
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="surface flex h-12 w-full items-center gap-3 px-3.5 text-left md:hidden"
          aria-haspopup="dialog"
        >
          <CurrentIcon className="size-4 shrink-0 text-primary" strokeWidth={1.9} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{current.label}</span>
          {status[active]?.meta ? <span className="shrink-0 text-xs text-subtle-foreground">{status[active]?.meta}</span> : null}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent side="bottom" className="max-h-[85dvh] gap-0 p-0 md:hidden">
            <SheetHeader className="px-4 pt-4 pb-2">
              <SheetTitle className="text-base">School Setup</SheetTitle>
              <SheetDescription className="sr-only">Choose a section</SheetDescription>
            </SheetHeader>
            <div className="overflow-y-auto px-2 pb-[calc(1rem+env(safe-area-inset-bottom))] [&_button]:h-11">{nav}</div>
          </SheetContent>
        </Sheet>

        <div key={active} className="min-w-0 animate-page-in">
          {panels[active]}
        </div>
      </div>
    </div>
  );
}

function NavItem({
  section,
  status,
  active,
  onSelect,
}: {
  section: SetupSection;
  status?: SectionStatus;
  active: boolean;
  onSelect: () => void;
}) {
  const { label, icon: Icon } = SECTION_META[section];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[0.8125rem] font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/40",
        active
          ? "bg-accent text-foreground shadow-[inset_2px_0_0_var(--primary)]"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
      )}
    >
      <Icon className={cn("size-4 shrink-0", active && "text-primary")} strokeWidth={1.85} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {status?.attention ? (
        <span className="tone-amber size-1.5 shrink-0 rounded-full bg-tone" title={status.attention}>
          <span className="sr-only">{status.attention}</span>
        </span>
      ) : null}
      {status?.meta ? <span className="shrink-0 text-xs font-normal text-subtle-foreground tabular-nums">{status.meta}</span> : null}
    </button>
  );
}

function Checklist({ steps, onGo }: { steps: SetupStep[]; onGo: (s: SetupSection) => void }) {
  const done = steps.filter((s) => s.done).length;
  const pct = Math.round((done / steps.length) * 100);
  return (
    <section className="surface overflow-hidden" aria-labelledby="setup-checklist">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5">
        <div>
          <h2 id="setup-checklist" className="text-heading">
            Finish setting up
          </h2>
          <p className="text-xs text-subtle-foreground">The rest of the app — attendance, timetable, fees, exams — builds on these.</p>
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">{done}</span> of {steps.length} done
        </p>
      </div>
      <div className="mx-4 mt-3 h-1 overflow-hidden rounded-full bg-muted sm:mx-5" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Setup progress">
        <div className="animate-grow-x h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <ol className="mt-3 grid gap-px border-t bg-border sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((step, i) => (
          // Phones list only what's left, so the checklist doesn't bury the page.
          <li key={step.label} className={cn("bg-card", step.done && "hidden sm:block")}>
            <button
              type="button"
              onClick={() => onGo(step.section)}
              className="group flex h-full w-full items-start gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 sm:px-5"
            >
              <span
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-semibold tabular-nums",
                  step.done ? "tone-emerald bg-tone/15 text-tone" : "text-muted-foreground ring-1 ring-border-strong ring-inset"
                )}
              >
                {step.done ? <Check className="size-3" strokeWidth={2.75} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-[0.8125rem] font-medium", step.done && "text-muted-foreground line-through decoration-border-strong")}>
                  {step.label}
                </span>
                <span className="block text-xs text-subtle-foreground">{step.hint}</span>
              </span>
              {!step.done ? <ChevronRight className="mt-0.5 size-4 shrink-0 text-subtle-foreground transition-transform group-hover:translate-x-0.5" /> : null}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
