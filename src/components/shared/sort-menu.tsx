"use client";

import { ArrowDownUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUrlFilters } from "@/components/tables/table-filters";

export type SortOption = { value: string; label: string };

/** Sort picker backed by `?sort=field:dir`; the page re-queries on the server. */
export function SortMenu({
  options,
  defaultValue,
  showLabel = false,
}: {
  options: SortOption[];
  defaultValue: string;
  /** Keep the label on phones (e.g. as a page action) instead of icon-only. */
  showLabel?: boolean;
}) {
  const filters = useUrlFilters();
  const current = filters.get("sort", defaultValue);
  const active = options.find((o) => o.value === current);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" aria-label={`Sort${active ? `: ${active.label}` : ""}`}>
            <ArrowDownUp /> <span className={showLabel ? undefined : "max-sm:sr-only"}>{active?.label ?? "Sort"}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={current}
            onValueChange={(v) => filters.update({ sort: v === defaultValue ? null : String(v) })}
          >
            {options.map((o) => (
              <DropdownMenuRadioItem key={o.value} value={o.value}>
                {o.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
