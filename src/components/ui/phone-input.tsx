"use client";

import * as React from "react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { localIndianPhone } from "@/lib/validations/common";

/**
 * Indian mobile number field: a fixed "+91" prefix the user can't edit, and
 * an input that takes just the 10-digit number. Works with react-hook-form's
 * `register` and as a controlled input. A stored "+91XXXXXXXXXX" value is
 * shown as its 10 digits.
 */
function PhoneInput({ className, ref, value, onChange, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const setRef = React.useCallback(
    (el: HTMLInputElement | null) => {
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
      // `register` fills the value through the ref; trim a stored +91 prefix for display.
      if (el && value === undefined) el.value = localIndianPhone(el.value);
    },
    [ref, value]
  );

  return (
    <div className="flex">
      <span
        aria-hidden
        className="inline-flex shrink-0 items-center rounded-l-lg border border-r-0 border-input bg-muted px-3 text-sm text-muted-foreground select-none"
      >
        +91
      </span>
      <Input
        ref={setRef}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={10}
        placeholder="10-digit mobile number"
        className={cn("rounded-l-none", className)}
        value={value === undefined ? undefined : localIndianPhone(String(value ?? ""))}
        onChange={(e) => {
          e.target.value = localIndianPhone(e.target.value);
          onChange?.(e);
        }}
        {...props}
      />
    </div>
  );
}

export { PhoneInput };
