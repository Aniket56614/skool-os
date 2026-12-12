"use client";

import { useCallback, useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";

type Option = { id: string; label: string };

export function ClassSubjectPicker({
  classes,
  subjects,
  selectedClassId,
  selectedSubjectId,
}: {
  classes: Option[];
  subjects: Option[];
  selectedClassId: string;
  selectedSubjectId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (!value) params.delete(key);
        else params.set(key, value);
      }
      startTransition(() => {
        router.push(`${pathname}?${params.toString()}`);
      });
    },
    [pathname, router, searchParams]
  );

  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
      <div className="min-w-0 space-y-1.5">
        <Label className="text-xs text-muted-foreground">Class</Label>
        <Select value={selectedClassId} onValueChange={(v) => v && updateParams({ classId: v, subjectId: null })}>
          <SelectTrigger className="w-full sm:w-52">
            <SelectValue placeholder="Select class" />
          </SelectTrigger>
          <SelectContent>
            {classes.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label className="text-xs text-muted-foreground">Subject</Label>
        <Select value={selectedSubjectId} onValueChange={(v) => v && updateParams({ subjectId: v })}>
          <SelectTrigger className="w-full sm:w-52">
            <SelectValue placeholder="Select subject" />
          </SelectTrigger>
          <SelectContent>
            {subjects.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
