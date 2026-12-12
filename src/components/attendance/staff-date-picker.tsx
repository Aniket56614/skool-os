"use client";

import { useRouter, usePathname } from "next/navigation";
import { Input } from "@/components/ui/input";

export function StaffDatePicker({ date, max }: { date: string; max: string }) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <Input
      type="date"
      defaultValue={date}
      max={max}
      className="w-full sm:w-44"
      onChange={(e) => router.push(`${pathname}?date=${e.target.value}`)}
    />
  );
}
