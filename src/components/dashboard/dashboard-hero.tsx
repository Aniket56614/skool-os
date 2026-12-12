import Link from "next/link";
import type { ReactNode } from "react";

/** One thing waiting on the user today, e.g. value "2" + label "leave requests". */
export type BriefItem = { value?: string; label: string; href: string; tone: "amber" | "rose" | "blue" };

const DOT = { amber: "bg-amber", rose: "bg-rose", blue: "bg-blue" } as const;

/**
 * Top of the dashboard: date, greeting, a row of chips for what's waiting on
 * the user today (each opens where it gets done), then the ask bar.
 */
export function DashboardHero({
  greeting,
  firstName,
  brief,
  action,
  children,
}: {
  greeting: string;
  firstName: string;
  /** Omit to skip the chips; pass [] to say the user is caught up. */
  brief?: BriefItem[];
  /** Optional link shown on the date line. */
  action?: ReactNode;
  /** The ask bar. */
  children?: ReactNode;
}) {
  const date = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Kolkata",
  });

  return (
    <section aria-labelledby="dashboard-greeting" className="mb-10 sm:mb-12">
      <div className="min-w-0">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{date}</p>
          {action}
        </div>
        <h1
          id="dashboard-greeting"
          className="mt-1 font-heading text-[2rem] leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-[2.25rem]"
        >
          {greeting}, {firstName}.
        </h1>
      </div>

      {brief ? <DayBrief items={brief} /> : null}

      {children ? (
        <div className="mt-6">
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** The status chips: dot + bold count + label, each a link. An empty list shows one calm "all clear" chip. */
export function DayBrief({ items, emptyLabel = "All caught up for today", label = "Waiting on you today" }: { items: BriefItem[]; emptyLabel?: string; label?: string }) {
  const chip =
    "inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-[0.8125rem] text-muted-foreground outline-none transition-colors";
  if (items.length === 0) {
    return (
      <p className="mt-4">
        <span className={chip}>
          <span aria-hidden className="size-1.5 rounded-full bg-emerald" /> {emptyLabel}
        </span>
      </p>
    );
  }
  return (
    <ul aria-label={label} className="mt-4 flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item.href + item.label} className="min-w-0">
          <Link
            href={item.href}
            className={`${chip} hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50`}
          >
            <span aria-hidden className={`size-1.5 rounded-full ${DOT[item.tone]}`} />
            <span>
              {item.value ? <span className="font-semibold text-foreground tabular-nums">{item.value} </span> : null}
              {item.label}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
