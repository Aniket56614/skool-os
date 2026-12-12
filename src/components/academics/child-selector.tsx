"use client";

import { useTransition } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";

type Option = { id: string; label: string };

export function ChildSelector({ options, selectedStudentId }: { options: Option[]; selectedStudentId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  function handleChange(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("studentId", value);
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  }

  return (
    <div className="max-w-xs space-y-1.5">
      <Label className="text-xs text-muted-foreground">Child</Label>
      <Select value={selectedStudentId} onValueChange={(v) => v && handleChange(v)}>
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Select child" />
        </SelectTrigger>
        <SelectContent>
          {options.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
