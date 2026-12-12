"use client";

import { ClearFilters, FilterBar, FilterGroup, FilterSelect, SearchField, useUrlFilters } from "@/components/tables/table-filters";

type ClassOption = { id: string; name: string };
type SectionOption = { id: string; name: string; classId: string };

const DUES_OPTIONS = [
  { value: "ALL", label: "All balances" },
  { value: "DUE", label: "Has dues" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "CLEAR", label: "Paid up" },
];

/** Search + class / section / balance filters for the student fee ledger on /fees. */
export function FeeStudentFilters({ classes, sections }: { classes: ClassOption[]; sections: SectionOption[] }) {
  const filters = useUrlFilters();
  const classId = filters.get("classId");
  const filteredSections = classId === "ALL" ? sections : sections.filter((s) => s.classId === classId);

  return (
    <FilterBar>
      <SearchField placeholder="Search student name or admission no." filters={filters} />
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
          label="Balance"
          value={filters.get("dues")}
          onChange={(v) => filters.update({ dues: v })}
          options={DUES_OPTIONS}
        />
        <ClearFilters filters={filters} keys={["q", "classId", "sectionId", "dues"]} />
      </FilterGroup>
    </FilterBar>
  );
}
