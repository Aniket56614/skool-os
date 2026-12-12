import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";

/**
 * Building blocks for person profile pages (students, staff): an ID-card
 * column on the left, metric tiles and detail panels on the right.
 */

/** "← All students" link that replaces the page header on profile pages. */
export function ProfileBackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="group mb-4 inline-flex items-center gap-1.5 rounded-md text-[0.8125rem] text-muted-foreground transition-colors hover:text-foreground print:hidden"
    >
      <ArrowLeft className="size-3.5 transition-transform duration-300 ease-snappy group-hover:-translate-x-0.5" />
      {label}
    </Link>
  );
}

/** Two columns from lg: the ID card stays in view while the details scroll. */
export function ProfileLayout({ card, children }: { card: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)]">
      <div className="lg:sticky lg:top-20">{card}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * A school ID card: a lanyard slot in a dotted header band, the photo
 * overlapping it, then name, subtitle, chips, key facts and (for managers)
 * a footer of controls.
 */
export function ProfileIdCard({
  photo,
  name,
  subtitle,
  chips,
  facts,
  footer,
}: {
  photo: ReactNode;
  name: string;
  subtitle?: ReactNode;
  chips?: ReactNode;
  facts: { label: string; value: ReactNode }[];
  footer?: ReactNode;
}) {
  return (
    <section aria-label="Profile" className="surface animate-fade-in-up overflow-hidden">
      <div
        aria-hidden
        className="relative h-20 border-b bg-surface-raised bg-[radial-gradient(var(--border-strong)_1px,transparent_1px)] bg-size-[14px_14px]"
      >
        <span className="absolute top-3.5 left-1/2 h-1.5 w-12 -translate-x-1/2 rounded-full bg-background ring-1 ring-border-strong ring-inset" />
      </div>

      <div className="-mt-12 flex flex-col items-center px-5 pb-5 text-center">
        {photo}
        <h1 className="text-title mt-3 text-balance">{name}</h1>
        {subtitle ? <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p> : null}
        {chips ? <div className="mt-3 flex flex-wrap justify-center gap-1.5">{chips}</div> : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 border-t px-5 py-4">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-xs text-subtle-foreground">{f.label}</dt>
            <dd className="mt-0.5 truncate text-sm font-medium">{f.value || "—"}</dd>
          </div>
        ))}
      </dl>

      {footer ? <div className="space-y-3 border-t bg-surface px-5 py-4">{footer}</div> : null}
    </section>
  );
}

/** Labelled control row inside the ID card footer. */
export function ProfileControl({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[0.8125rem] text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/** Small metric tile for the strip at the top of the details column. */
export function ProfileMetric({
  icon: Icon,
  label,
  value,
  detail,
  tone,
  index = 0,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  /** Colours the value when it carries meaning (e.g. low attendance). */
  tone?: Tone;
  index?: number;
  /** Optional visual under the figure (a bar, a meter). */
  children?: ReactNode;
}) {
  return (
    <div
      className={cn("group/metric surface surface-lift animate-fade-in-up flex min-w-0 flex-col gap-2 p-4", tone && toneClass(tone))}
      style={{ "--stagger-delay": `${80 + index * 50}ms` } as React.CSSProperties}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[0.8125rem] text-muted-foreground">{label}</p>
        <Icon
          aria-hidden
          className="size-4 shrink-0 text-subtle-foreground transition-[color,rotate,scale] duration-300 ease-snappy group-hover/metric:-rotate-8 group-hover/metric:scale-115 group-hover/metric:text-primary"
          strokeWidth={1.75}
        />
      </div>
      <p className={cn("text-metric text-2xl", tone ? "text-tone" : "text-foreground")}>{value}</p>
      {children}
      {detail ? <p className="truncate text-xs text-subtle-foreground">{detail}</p> : null}
    </div>
  );
}

/** Thin horizontal meter that grows in from the left. */
export function Meter({ value, tone = "primary", label }: { value: number; tone?: Tone; label: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", toneClass(tone))}
    >
      <div className="animate-grow-x h-full rounded-full bg-tone" style={{ width: `${pct}%`, "--stagger-delay": "200ms" } as React.CSSProperties} />
    </div>
  );
}

/** One bar split into coloured segments (e.g. attendance by status), with a legend. */
export function SegmentBar({ segments, label }: { segments: { label: string; value: number; tone: Tone }[]; label: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <div>
      <div role="img" aria-label={`${label}: ${segments.map((s) => `${s.label} ${s.value}`).join(", ")}`} className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
        {total > 0
          ? segments
              .filter((s) => s.value > 0)
              .map((s, i) => (
                <span
                  key={s.label}
                  className={cn("animate-grow-x h-full bg-tone first:rounded-l-full last:rounded-r-full", toneClass(s.tone))}
                  style={{ width: `${(s.value / total) * 100}%`, "--stagger-delay": `${150 + i * 90}ms` } as React.CSSProperties}
                />
              ))
          : null}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        {segments.map((s) => (
          <li key={s.label} className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", toneClass(s.tone))}>
            <span className="size-2 rounded-full bg-tone" />
            {s.label}
            <span className="font-semibold text-foreground tabular-nums">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Label/value grid for contact and record details. */
export function DetailList({ items, className }: { items: { label: string; value: ReactNode; wide?: boolean }[]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", className)}>
      {items.map((i) => (
        <div key={i.label} className={cn("min-w-0", i.wide && "sm:col-span-2")}>
          <dt className="text-xs text-subtle-foreground">{i.label}</dt>
          <dd className="mt-0.5 text-sm font-medium break-words">{i.value || <span className="text-subtle-foreground">Not added</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function formatProfileDate(d: Date) {
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
