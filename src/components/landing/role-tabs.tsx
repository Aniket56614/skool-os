"use client";

import { useEffect, useRef, useState } from "react";
import { Check, GraduationCap, IndianRupee, School, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { ShotStage, type Shot } from "@/components/landing/shot-stage";

export type Role = {
  id: "leaders" | "office" | "teachers" | "families";
  label: string;
  title: string;
  points: string[];
  /** One desktop screenshot, or one or two phone screenshots. */
  shots: Shot[];
  phone?: boolean;
  /** Which screen is showing, e.g. "School Insights · Principal". */
  caption: string;
  note?: string;
};

// Icons live here, not in the data: components can't cross the server → client boundary.
const ICONS = { leaders: School, office: IndianRupee, teachers: GraduationCap, families: UsersRound };

/**
 * "Different roles, one shared picture": a segmented control swaps the screens
 * and talking points. While the section is on screen it advances by itself
 * (the active segment fills like a progress bar); any click hands control to
 * the visitor for good. With reduced motion there is no fill, so no advancing.
 */
export function RoleTabs({ roles }: { roles: Role[] }) {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [inView, setInView] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const role = roles[active];

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.45 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const choose = (i: number) => {
    setAuto(false);
    setActive(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (active + step + roles.length) % roles.length;
    choose(next);
    tabs.current[next]?.focus();
  };

  return (
    <div ref={root} className="sk-roles grid gap-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-14">
      <div className="flex flex-col">
        <div
          role="tablist"
          aria-label="Choose a role"
          onKeyDown={onKeyDown}
          className="grid grid-cols-2 gap-1 rounded-2xl border border-border-strong bg-surface p-1 shadow-[0_1px_2px_oklch(0.25_0.05_260/0.05)] sm:grid-cols-4 lg:grid-cols-2"
        >
          {roles.map((r, i) => {
            const Icon = ICONS[r.id];
            const on = i === active;
            return (
              <button
                key={r.id}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                id={`role-tab-${r.id}`}
                role="tab"
                type="button"
                aria-selected={on}
                aria-controls="role-panel"
                tabIndex={on ? 0 : -1}
                onClick={() => choose(i)}
                className={cn(
                  "relative flex h-12 items-center justify-center gap-2 overflow-clip rounded-xl text-sm font-medium transition-colors",
                  on ? "bg-primary text-primary-foreground shadow-[0_6px_14px_-6px_oklch(0.52_0.19_260/0.6)]" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-4" strokeWidth={1.9} />
                {r.label}
                {on && auto && inView && (
                  <span
                    key={`${r.id}-${active}`}
                    aria-hidden
                    className="sk-progress absolute inset-x-0 bottom-0 h-[3px] origin-left bg-white/55"
                    onAnimationEnd={() => setActive((a) => (a + 1) % roles.length)}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div id="role-panel" role="tabpanel" aria-labelledby={`role-tab-${role.id}`} className="mt-10 flex-1">
          <h3 key={role.id} className="sk-swap font-heading text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.03em] text-balance">
            {role.title}
          </h3>
          <ul key={`${role.id}-points`} className="sk-swap mt-7 space-y-4">
            {role.points.map((p) => (
              <li key={p} className="flex gap-3.5 text-pretty text-muted-foreground">
                <span aria-hidden className="mt-0.5 grid size-5.5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {p}
              </li>
            ))}
          </ul>
          {role.note && <p className="mt-7 text-sm text-subtle-foreground">{role.note}</p>}
        </div>
      </div>

      <ShotStage
        active={active}
        className="aspect-[16/12] sm:aspect-[16/11]"
        scenes={roles.map((r) => ({ key: r.id, shots: r.shots, phone: r.phone, caption: r.caption }))}
      />
    </div>
  );
}
