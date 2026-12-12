"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertCircle, MoreHorizontal, Plus } from "lucide-react";
import type { ActionResult } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * Small, shared pieces for the School Setup screens: every add/edit runs in a
 * controlled dialog that keeps server errors inline, every delete asks first,
 * and per-row actions live behind one "⋯" menu so rows stay calm.
 */

/** Runs a server action, toasting the outcome; `onSuccess` fires only when it worked. */
export function useSetupAction() {
  const [isPending, startTransition] = useTransition();
  function run(action: () => Promise<ActionResult>, onSuccess?: () => void) {
    startTransition(async () => {
      const result = await action();
      if (result.error) toast.error(result.error);
      else {
        if (result.success) toast.success(result.success);
        onSuccess?.();
      }
    });
  }
  return { isPending, run };
}

/** A form dialog whose submit calls a server action; errors stay in the dialog. */
export function EditDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel = "Save",
  onSubmit,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  submitLabel?: string;
  /** Return null to skip the call (e.g. client-side validation failed). */
  onSubmit: () => Promise<ActionResult> | null;
  children: ReactNode;
  className?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (!next) setError(null);
    onOpenChange(next);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const pending = onSubmit();
    if (!pending) return;
    setError(null);
    startTransition(async () => {
      const result = await pending;
      if (result.error) {
        setError(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={className}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Are you sure?" before a delete. A refusal from the server (record in use) is shown in place. */
export function ConfirmDelete({
  target,
  onClose,
  title,
  description,
  confirmLabel = "Delete",
  action,
}: {
  /** Truthy opens the dialog. */
  target: unknown;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  action: () => Promise<ActionResult>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function close() {
    setError(null);
    onClose();
  }

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setError(result.error);
        return;
      }
      toast.success(result.success ?? "Deleted.");
      close();
    });
  }

  return (
    <AlertDialog open={!!target} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={isPending}>
            {isPending ? "Deleting…" : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export type RowAction =
  | { label: string; icon: React.ComponentType<{ className?: string }>; onSelect: () => void; disabled?: boolean; destructive?: boolean }
  | "separator";

/** The per-row "⋯" menu. */
export function RowMenu({ label, actions, disabled }: { label: string; actions: RowAction[]; disabled?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button size="icon-sm" variant="ghost" aria-label={`Actions for ${label}`} disabled={disabled} className="shrink-0" />}
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {actions.map((a, i) =>
          a === "separator" ? (
            <DropdownMenuSeparator key={i} />
          ) : (
            <DropdownMenuItem key={a.label} disabled={a.disabled} variant={a.destructive ? "destructive" : "default"} onClick={a.onSelect}>
              <a.icon /> {a.label}
            </DropdownMenuItem>
          )
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Label + control + optional hint/error, stacked. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-subtle-foreground">{hint}</p> : null}
    </div>
  );
}

/** A one-line "type and press Enter" adder for name-only lists. */
export function InlineAdd({
  placeholder,
  buttonLabel = "Add",
  ariaLabel,
  onAdd,
  className,
}: {
  placeholder: string;
  buttonLabel?: string;
  ariaLabel: string;
  /** Resolve true to clear the input. */
  onAdd: (value: string) => Promise<boolean>;
  className?: string;
}) {
  const [value, setValue] = useState("");
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = value.trim();
    if (!v) return;
    startTransition(async () => {
      if (await onAdd(v)) setValue("");
    });
  }

  return (
    <form onSubmit={submit} className={cn("flex gap-2", className)}>
      <Input aria-label={ariaLabel} placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} className="h-8 min-w-0 flex-1 text-sm" />
      <Button type="submit" size="sm" variant="outline" disabled={isPending || !value.trim()}>
        <Plus /> {buttonLabel}
      </Button>
    </form>
  );
}

/** Calls an action and toasts; resolves true on success. For use with InlineAdd. */
export async function runAndToast(action: Promise<ActionResult>): Promise<boolean> {
  const result = await action;
  if (result.error) {
    toast.error(result.error);
    return false;
  }
  toast.success(result.success ?? "Saved.");
  return true;
}

/** A quiet count/meta line used across setup rows ("3 sections · 96 students"). */
export function Meta({ items, className }: { items: (string | null | false | undefined)[]; className?: string }) {
  const shown = items.filter(Boolean) as string[];
  if (shown.length === 0) return null;
  return <p className={cn("truncate text-xs text-subtle-foreground", className)}>{shown.join(" · ")}</p>;
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Formats a @db.Date value (stored at UTC midnight) without shifting the day. */
export function formatDay(date: Date, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  return date.toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
}

/** yyyy-mm-dd for a @db.Date value — what <input type="date"> expects. */
export function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}
