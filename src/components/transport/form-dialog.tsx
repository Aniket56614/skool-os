"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertCircle, Check, ChevronDown, Loader2, Pencil, Plus } from "lucide-react";
import type { ActionResult } from "@/actions/auth";

export type FormField = {
  name: string;
  label: string;
  /** "checkboxes" picks any number of `options`; its value is their ids joined with commas. */
  /** "phone" is an Indian mobile number with a fixed +91 prefix. */
  type: "text" | "number" | "date" | "time" | "select" | "textarea" | "checkboxes" | "phone" | "password";
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  required?: boolean;
};

/** One height, fill and focus ring for every single-line control in the form. */
const CONTROL_CLASS =
  "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm shadow-card transition-[border-color,box-shadow] outline-none hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 pointer-coarse:h-11";

/** Native date/time pickers: a muted icon that brightens on hover. */
const PICKER_CLASS =
  "cursor-pointer [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-50 [&::-webkit-calendar-picker-indicator]:transition-opacity hover:[&::-webkit-calendar-picker-indicator]:opacity-90";

/**
 * One dialog for every add/edit form. Values travel as plain strings
 * to a server action, which does the real validation — nothing here is trusted.
 */
export function FormDialog({
  title,
  description,
  mode,
  addLabel,
  fields,
  initial = {},
  action,
  triggerLabel,
  submitLabel = "Save",
}: {
  title: string;
  /** Short line under the title; defaults to a note about required fields. */
  description?: string;
  mode: "add" | "edit";
  addLabel?: string;
  /** Renders the trigger as a small outlined text button (e.g. "Return") instead of the default. */
  triggerLabel?: string;
  submitLabel?: string;
  fields: FormField[];
  initial?: Record<string, string>;
  action: (values: Record<string, string>) => Promise<ActionResult>;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const bodyRef = useRef<HTMLDivElement>(null);
  const hasRequired = fields.some((f) => f.required);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setValues(initial);
      setError(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await action(values);
      if (result.error) {
        setError(result.error);
        bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      toast.success(result.success ?? "Saved.");
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {triggerLabel ? (
          <Button variant="outline" size="sm">
            {triggerLabel}
          </Button>
        ) : mode === "add" ? (
          <Button size="sm">
            <Plus className="h-4 w-4" /> {addLabel ?? "Add"}
          </Button>
        ) : (
          <Button variant="ghost" size="icon-sm" aria-label={title}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
      </DialogTrigger>
      {/* Pinned header and footer with one scrolling body; a bottom sheet on phones. */}
      <DialogContent className="flex max-h-[min(46rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[92dvh] max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="flex-row items-start gap-3.5 border-b px-6 pt-5 pb-4 pr-14">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary ring-1 ring-primary/20 ring-inset">
              {mode === "add" ? <Plus className="size-4.5" /> : <Pencil className="size-4" />}
            </span>
            <div className="min-w-0 space-y-1">
              <DialogTitle className="text-base">{title}</DialogTitle>
              <DialogDescription className="text-[0.8125rem]">
                {description ??
                  (hasRequired ? (
                    <>
                      Fields marked <span className="text-destructive">*</span> are required.
                    </>
                  ) : (
                    "Fill in the details below."
                  ))}
              </DialogDescription>
            </div>
          </DialogHeader>

          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
            {error ? (
              <Alert variant="destructive" className="mb-5">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 items-start gap-x-4 gap-y-5 sm:grid-cols-2">
              {fields.map((f) => {
                const value = values[f.name] ?? "";
                const set = (v: string) => setValues((prev) => ({ ...prev, [f.name]: v }));
                const wide = f.type === "textarea" || f.type === "checkboxes" ? "sm:col-span-2" : "";
                const id = `f-${f.name}`;
                const hintId = f.hint ? `${id}-hint` : undefined;
                const isPicker = f.type === "date" || f.type === "time";
                return (
                  <div key={f.name} className={`flex min-w-0 flex-col gap-2 ${wide}`}>
                    <Label id={`${id}-label`} htmlFor={f.type === "checkboxes" ? undefined : id} className="gap-0.5">
                      {f.label}
                      {f.required ? (
                        <span aria-hidden className="text-destructive">
                          *
                        </span>
                      ) : null}
                    </Label>

                    {f.type === "select" ? (
                      <div className="relative">
                        <select
                          id={id}
                          value={value}
                          aria-describedby={hintId}
                          onChange={(e) => set(e.target.value)}
                          className={`${CONTROL_CLASS} cursor-pointer appearance-none pr-9 ${value ? "" : "text-muted-foreground"}`}
                        >
                          {f.required ? null : <option value="">None</option>}
                          {(f.options ?? []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          aria-hidden
                          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                      </div>
                    ) : f.type === "checkboxes" ? (
                      <div role="group" aria-labelledby={`${id}-label`} aria-describedby={hintId} className="flex flex-wrap gap-2">
                        {(f.options ?? []).map((o) => {
                          const picked = value.split(",").filter(Boolean);
                          const on = picked.includes(o.value);
                          return (
                            <button
                              key={o.value}
                              type="button"
                              aria-pressed={on}
                              onClick={() => set((on ? picked.filter((v) => v !== o.value) : [...picked, o.value]).join(","))}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[0.8125rem] font-medium transition-[color,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/25 ${
                                on
                                  ? "border-primary/50 bg-primary/12 text-primary"
                                  : "border-input bg-card text-muted-foreground hover:border-border-strong hover:text-foreground"
                              }`}
                            >
                              {on ? <Check className="-ml-0.5 size-3.5" /> : null}
                              {o.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : f.type === "phone" ? (
                      <PhoneInput id={id} aria-describedby={hintId} value={value} onChange={(e) => set(e.target.value)} />
                    ) : f.type === "textarea" ? (
                      <Textarea
                        id={id}
                        rows={3}
                        aria-describedby={hintId}
                        value={value}
                        onChange={(e) => set(e.target.value)}
                        placeholder={f.placeholder}
                        className="min-h-24 resize-none"
                      />
                    ) : (
                      <Input
                        id={id}
                        type={f.type}
                        aria-describedby={hintId}
                        value={value}
                        onChange={(e) => set(e.target.value)}
                        placeholder={f.placeholder}
                        step={f.type === "number" ? "any" : undefined}
                        className={`${CONTROL_CLASS} ${isPicker ? PICKER_CLASS : ""} ${isPicker && !value ? "text-muted-foreground" : ""}`}
                      />
                    )}

                    {f.hint ? (
                      <p id={hintId} className="text-xs leading-snug text-muted-foreground">
                        {f.hint}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-2 border-t bg-surface px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="sm:min-w-28">
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Saving…
                </>
              ) : (
                submitLabel
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
