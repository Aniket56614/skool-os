"use client";

import { ClearFilters, FilterBar, FilterGroup, FilterSelect, SearchField, useUrlFilters } from "@/components/tables/table-filters";

const ACTION_OPTIONS = [
  { value: "ALL", label: "All changes" },
  { value: "CREATE", label: "Created" },
  { value: "UPDATE", label: "Updated" },
  { value: "DELETE", label: "Deleted" },
];

const PERIOD_OPTIONS = [
  { value: "ALL", label: "Any time" },
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

export function AuditFilters({
  areas,
  users,
}: {
  areas: { value: string; label: string }[];
  users: { value: string; label: string }[];
}) {
  const filters = useUrlFilters();

  return (
    <FilterBar>
      <SearchField placeholder="Search record or details" filters={filters} />
      <FilterGroup>
        <FilterSelect
          label="Area"
          value={filters.get("area")}
          onChange={(v) => filters.update({ area: v })}
          options={[{ value: "ALL", label: "All areas" }, ...areas]}
        />
        <FilterSelect
          label="Change"
          value={filters.get("action")}
          onChange={(v) => filters.update({ action: v })}
          options={ACTION_OPTIONS}
        />
        <FilterSelect
          label="Changed by"
          value={filters.get("user")}
          onChange={(v) => filters.update({ user: v })}
          options={[{ value: "ALL", label: "Anyone" }, ...users]}
        />
        <FilterSelect
          label="Period"
          value={filters.get("days")}
          onChange={(v) => filters.update({ days: v })}
          options={PERIOD_OPTIONS}
        />
        <ClearFilters filters={filters} keys={["q", "area", "action", "user", "days"]} />
      </FilterGroup>
    </FilterBar>
  );
}
