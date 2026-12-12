"use client";

import { ClearFilters, FilterBar, FilterGroup, FilterSelect, SearchField, useUrlFilters } from "@/components/tables/table-filters";

type Option = { id: string; name: string };

const STATUS_OPTIONS = [
  { value: "ALL", label: "All statuses" },
  { value: "ACTIVE", label: "Active" },
  { value: "RESIGNED", label: "Resigned" },
  { value: "TERMINATED", label: "Terminated" },
];

export function StaffFilters({ departments }: { departments: Option[] }) {
  const filters = useUrlFilters();
  return (
    <FilterBar>
      <SearchField placeholder="Search name or employee ID" filters={filters} />
      <FilterGroup>
        <FilterSelect
          label="Department"
          value={filters.get("departmentId")}
          onChange={(v) => filters.update({ departmentId: v })}
          options={[{ value: "ALL", label: "All departments" }, ...departments.map((d) => ({ value: d.id, label: d.name }))]}
        />
        <FilterSelect
          label="Status"
          value={filters.get("status")}
          onChange={(v) => filters.update({ status: v })}
          options={STATUS_OPTIONS}
        />
        <ClearFilters filters={filters} keys={["q", "departmentId", "status"]} />
      </FilterGroup>
    </FilterBar>
  );
}
