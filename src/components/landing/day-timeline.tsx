"use client";

import { useEffect, useRef, useState } from "react";
import { Bus, ChartLine, ClipboardCheck, House, IndianRupee } from "lucide-react";
import { cn } from "@/lib/utils";
import { ShotStage, type Shot } from "@/components/landing/shot-stage";

export type Stop = {
  id: "attendance" | "fees" | "insights" | "transport" | "home";
  time: string;
  period: "am" | "pm";
  title: string;
  body: string;
  shots: Shot[];
  phone?: boolean;
  caption: string;
};

const ICONS = { attendance: ClipboardCheck, fees: IndianRupee, insights: ChartLine, transport: Bus, home: House };

/**
 * The school day as a timeline. The stop nearest the middle of the viewport
 * lights up and the sticky stage beside it shows that hour's screen; clicking
 * a stop jumps the stage there too.
 */
export function DayTimeline({ stops }: { stops: Stop[] }) {
  const [active, setActive] = useState(0);
  const items = useRef<(HTMLLIElement | null)[]>([]);

  // The current hour is the last stop whose top has passed 55% of the viewport,
  // so fast scrolls and the final stop (which may never reach the middle) both land right.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.55;
      let next = 0;
      items.current.forEach((el, i) => {
        if (el && el.getBoundingClientRect().top < line) next = i;
      });
      setActive(next);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:gap-14">
      <ol className="relative">
        <span aria-hidden className="absolute top-6 bottom-6 left-[1.45rem] w-px bg-border-strong" />
        {/* The rail fills in blue up to the current hour. */}
        <span
          aria-hidden
          className="absolute top-6 bottom-6 left-[1.45rem] w-px origin-top bg-primary transition-transform duration-500"
          style={{ transform: `scaleY(${active / (stops.length - 1)})` }}
        />
        {stops.map((s, i) => {
          const Icon = ICONS[s.id];
          const on = i === active;
          const past = i < active;
          return (
            <li
              key={s.id}
              ref={(el) => {
                items.current[i] = el;
              }}
              data-index={i}
              className="relative pb-12 last:pb-0"
            >
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-pressed={on}
                className="group grid w-full grid-cols-[2.9rem_minmax(0,1fr)] gap-x-5 text-left"
              >
                <span
                  className={cn(
                    "relative grid size-[2.9rem] place-items-center rounded-full border transition-all duration-300",
                    on
                      ? "scale-110 border-primary bg-primary text-primary-foreground shadow-[0_0_0_6px_oklch(0.52_0.19_260/0.12)]"
                      : past
                        ? "border-primary/50 bg-background text-primary"
                        : "border-border-strong bg-background text-subtle-foreground group-hover:text-primary",
                  )}
                >
                  <Icon aria-hidden className="size-5" strokeWidth={1.8} />
                </span>
                <span className="block pt-1">
                  <span className="flex items-baseline gap-3">
                    <span className={cn("font-heading text-xl font-semibold tracking-[-0.02em] tabular-nums transition-colors", on ? "text-primary" : "text-subtle-foreground")}>
                      {s.time}
                      <span className="ml-0.5 text-xs font-medium tracking-normal">{s.period}</span>
                    </span>
                    <span className="font-heading text-lg font-semibold tracking-[-0.01em]">{s.title}</span>
                  </span>
                  <span className={cn("mt-1.5 block max-w-sm text-pretty transition-colors", on ? "text-foreground/80" : "text-muted-foreground")}>{s.body}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="hidden lg:block">
        <div className="sticky top-28">
          <ShotStage
            active={active}
            desktopWidth="165%"
            className="aspect-[5/4.4]"
            scenes={stops.map((s) => ({ key: s.id, shots: s.shots, phone: s.phone, caption: s.caption }))}
          />
        </div>
      </div>
    </div>
  );
}
