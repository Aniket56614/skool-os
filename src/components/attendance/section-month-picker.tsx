"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";

type SectionOption = { id: string; label: string };

export function SectionMonthPicker({
  sections,
  selectedSectionId,
  selectedMonth,
}: {
  sections: SectionOption[];
  selectedSectionId: string;
  selectedMonth: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function update(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
      {sections.length > 0 ? (
        <Select value={selectedSectionId} onValueChange={(v) => v && update("sectionId", v)}>
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue placeholder="Select section" />
          </SelectTrigger>
          <SelectContent>
            {sections.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Input
        type="month"
        value={selectedMonth}
        max={new Date().toISOString().slice(0, 7)}
        onChange={(e) => e.target.value && update("month", e.target.value)}
        className="w-full sm:w-44"
      />
    </div>
  );
}
