import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const SECTION_TONE_STYLES: Record<string, string> = {
  info: "bg-blue/10 text-blue",
  success: "bg-emerald/10 text-emerald",
  violet: "bg-violet/10 text-violet",
  orange: "bg-amber/10 text-amber",
  danger: "bg-destructive/10 text-destructive",
};

export function SectionHeading({
  icon: Icon,
  tone,
  title,
}: {
  icon: LucideIcon;
  tone: keyof typeof SECTION_TONE_STYLES;
  title: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", SECTION_TONE_STYLES[tone])}>
        <Icon className="h-3.5 w-3.5" />
      </div>
      <h3 className="font-heading text-base font-semibold">{title}</h3>
    </div>
  );
}

export function SectionCard({
  icon,
  tone,
  title,
  action,
  children,
  className,
}: {
  icon: LucideIcon;
  tone: keyof typeof SECTION_TONE_STYLES;
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("card-surface p-5", className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SectionHeading icon={icon} tone={tone} title={title} />
        {action}
      </div>
      {children}
    </div>
  );
}
