"use client";

import { ClearFilters, FilterBar, FilterGroup, FilterSelect, SearchField, useUrlFilters } from "@/components/tables/table-filters";

type Filter = { key: string; label: string; options: { value: string; label: string }[] };

/** Search box (+ optional selects) for the library lists, kept in the URL. */
export function LibrarySearch({ placeholder, filters: selects = [], className = "mb-4" }: { placeholder: string; filters?: Filter[]; className?: string }) {
  const filters = useUrlFilters();
  return (
    <FilterBar className={className}>
      <SearchField placeholder={placeholder} filters={filters} />
      {selects.length > 0 ? (
        <FilterGroup>
          {selects.map((f) => (
            <FilterSelect key={f.key} label={f.label} value={filters.get(f.key)} onChange={(v) => filters.update({ [f.key]: v })} options={f.options} />
          ))}
          <ClearFilters filters={filters} keys={["q", ...selects.map((f) => f.key)]} />
        </FilterGroup>
      ) : null}
    </FilterBar>
  );
}
