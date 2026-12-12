"use client";

import * as React from "react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";

/**
 * A number typed as text: no spinner arrows, and scrolling the page over it
 * never changes the value (unlike `type="number"`). Only digits (and one
 * decimal point when `decimals` is on) get in. Shows Indian digit grouping
 * ("29,999") while not being edited, with an optional fixed prefix/suffix.
 */
export function AmountInput({
  value,
  onValueChange,
  prefix,
  suffix,
  decimals = false,
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "prefix"> & {
  /** The plain number as a string ("29999", "18.5", ""). */
  value: string;
  onValueChange: (value: string) => void;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  decimals?: boolean;
}) {
  const [editing, setEditing] = React.useState(false);
  const shown = editing || value === "" || Number.isNaN(Number(value)) ? value : Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 });

  return (
    <div className="relative">
      {prefix ? (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
          {prefix}
        </span>
      ) : null}
      <Input
        {...props}
        type="text"
        inputMode={decimals ? "decimal" : "numeric"}
        autoComplete="off"
        value={shown}
        onFocus={(e) => {
          setEditing(true);
          props.onFocus?.(e);
        }}
        onBlur={(e) => {
          setEditing(false);
          props.onBlur?.(e);
        }}
        onChange={(e) => {
          let next = e.target.value.replace(decimals ? /[^\d.]/g : /\D/g, "");
          if (decimals) next = next.replace(/(\..*)\./g, "$1");
          onValueChange(next);
        }}
        className={cn("tabular-nums", prefix ? "pl-7" : "", suffix ? "pr-9" : "", className)}
      />
      {suffix ? (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
          {suffix}
        </span>
      ) : null}
    </div>
  );
}
