"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Choice<T extends string> = { value: T; label: ReactNode; hint?: ReactNode };

/**
 * A small set of one-tap choices (native radios underneath, so arrow keys and
 * screen readers work). `chips` wraps short labels; `cards` stacks options
 * that carry a hint line.
 */
export function ChoiceGroup<T extends string>({
  label,
  value,
  onChange,
  choices,
  variant = "chips",
  disabled,
  className,
}: {
  /** Accessible name for the group (shown by the caller's own <Label>, if any). */
  label: string;
  value: T;
  onChange: (value: T) => void;
  choices: Choice<T>[];
  variant?: "chips" | "cards";
  disabled?: boolean;
  className?: string;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn(variant === "chips" ? "flex flex-wrap gap-1.5" : "grid gap-2", className)}>
      {choices.map((c) => {
        const checked = c.value === value;
        return (
          <label
            key={c.value}
            className={cn(
              "relative cursor-pointer border text-sm transition-[background-color,border-color,color] duration-150 ease-snappy",
              "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
              variant === "chips" ? "inline-flex h-8 items-center rounded-lg px-3 font-medium" : "flex items-start gap-3 rounded-xl px-3.5 py-3",
              checked
                ? "border-primary/60 bg-primary/10 text-foreground"
                : "border-border bg-transparent text-muted-foreground hover:border-border-strong hover:bg-accent/40 hover:text-foreground"
            )}
          >
            <input
              type="radio"
              name={name}
              value={c.value}
              checked={checked}
              disabled={disabled}
              onChange={() => onChange(c.value)}
              className="sr-only"
            />
            {variant === "cards" ? (
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                  checked ? "border-primary bg-primary" : "border-muted-foreground/50"
                )}
              >
                {checked ? <span className="size-1.5 rounded-full bg-primary-foreground" /> : null}
              </span>
            ) : null}
            {variant === "cards" ? (
              <span className="min-w-0">
                <span className="block font-medium text-foreground">{c.label}</span>
                {c.hint ? <span className="mt-0.5 block text-[0.8125rem] text-pretty text-muted-foreground">{c.hint}</span> : null}
              </span>
            ) : (
              c.label
            )}
          </label>
        );
      })}
    </div>
  );
}
