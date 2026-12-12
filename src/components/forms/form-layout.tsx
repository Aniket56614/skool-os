"use client";

import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type FormSectionMeta = { id: string; title: string; icon?: LucideIcon };

/**
 * A titled group of fields. On wide screens the title/description sit in a
 * left column and the fields on the right (Stripe/Linear settings style).
 */
export function FormSection({
  id,
  title,
  description,
  icon: Icon,
  action,
  children,
  contentClassName,
}: {
  id: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
  contentClassName?: string;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="surface scroll-mt-24">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 sm:flex-nowrap sm:px-5">
        <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-3">
          {Icon ? (
            <span className="tone-primary mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-tone/10 text-tone">
              <Icon className="size-4" strokeWidth={1.9} />
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-heading">
              {title}
            </h2>
            {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
          </div>
        </div>
        {action}
      </div>
      <div className={cn("p-4 sm:p-5", contentClassName)}>{children}</div>
    </section>
  );
}

/** Scroll-spy step list for long forms — doubles as a progress indicator. */
export function FormSectionNav({ sections }: { sections: FormSectionMeta[] }) {
  const [active, setActive] = useState(sections[0]?.id);
  const [seen, setSeen] = useState<Set<string>>(() => new Set(sections[0] ? [sections[0].id] : []));

  const activate = (id: string) => {
    setActive(id);
    setSeen((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  };

  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      // The last sections may be too short to ever scroll up to the trigger
      // line, so reaching the bottom of the page activates the final step.
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const line = window.innerHeight * 0.3;
      const current = atBottom ? els[els.length - 1] : els.findLast((el) => el.getBoundingClientRect().top <= line) ?? els[0];
      activate(current.id);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [sections]);

  const activeIndex = sections.findIndex((s) => s.id === active);

  return (
    <nav aria-label="Form sections" className="sticky top-20 hidden self-start lg:block">
      <p className="text-label mb-3">
        Step {Math.max(1, activeIndex + 1)} of {sections.length}
      </p>
      <div className="mb-4 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500 ease-snappy"
          style={{ width: `${((activeIndex + 1) / sections.length) * 100}%` }}
        />
      </div>
      <ol className="space-y-0.5">
        {sections.map((s, i) => {
          const isActive = s.id === active;
          const done = seen.has(s.id) && i < activeIndex;
          return (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                onClick={() => activate(s.id)}
                aria-current={isActive ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.8125rem] transition-colors",
                  isActive ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                )}
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.625rem] font-semibold tabular-nums transition-colors",
                    isActive && "border-primary bg-primary text-primary-foreground",
                    done && "border-primary/40 bg-primary/15 text-primary"
                  )}
                >
                  {i + 1}
                </span>
                {s.title}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Sticky footer holding Cancel / Submit so the primary action is always reachable. */
export function FormActions({ children, hint }: { children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="sticky bottom-[calc(var(--mobile-nav-h)+1rem)] z-10">
      <div className="flex items-center justify-between gap-3 rounded-xl border bg-popover/90 px-4 py-3 shadow-overlay backdrop-blur-xl">
        <p className="hidden text-xs text-muted-foreground sm:block">{hint}</p>
        <div className="ml-auto flex items-center gap-2">{children}</div>
      </div>
    </div>
  );
}
