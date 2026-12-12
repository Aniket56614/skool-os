"use client";

import { ClearFilters, FilterBar, FilterGroup, FilterSelect, SearchField, useUrlFilters } from "@/components/tables/table-filters";

type ClassOption = { id: string; name: string };
type SectionOption = { id: string; name: string; classId: string };

const STATUS_OPTIONS = [
  { value: "ALL", label: "All statuses" },
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "TRANSFERRED", label: "Transferred" },
  { value: "GRADUATED", label: "Graduated" },
  { value: "LEFT", label: "Left" },
];

export function StudentFilters({ classes, sections }: { classes: ClassOption[]; sections: SectionOption[] }) {
  const filters = useUrlFilters();
  const classId = filters.get("classId");
  const filteredSections = classId === "ALL" ? sections : sections.filter((s) => s.classId === classId);

  return (
    <FilterBar>
      <SearchField placeholder="Search name or admission no." filters={filters} />
      <FilterGroup>
        <FilterSelect
          label="Class"
          value={classId}
          onChange={(v) => filters.update({ classId: v, sectionId: null })}
          options={[{ value: "ALL", label: "All classes" }, ...classes.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <FilterSelect
          label="Section"
          value={filters.get("sectionId")}
          onChange={(v) => filters.update({ sectionId: v })}
          options={[{ value: "ALL", label: "All sections" }, ...filteredSections.map((s) => ({ value: s.id, label: s.name }))]}
        />
        <FilterSelect
          label="Status"
          value={filters.get("status")}
          onChange={(v) => filters.update({ status: v })}
          options={STATUS_OPTIONS}
        />
        <ClearFilters filters={filters} keys={["q", "classId", "sectionId", "status"]} />
      </FilterGroup>
    </FilterBar>
  );
}
