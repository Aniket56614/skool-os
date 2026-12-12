"use client";

import { useState } from "react";
import { Network, Pencil, Trash2 } from "lucide-react";
import { createDepartment, deleteDepartment, updateDepartment } from "@/actions/academic-structure";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Input } from "@/components/ui/input";
import { ConfirmDelete, EditDialog, Field, InlineAdd, Meta, RowMenu, plural, runAndToast } from "./setup-ui";

type Department = { id: string; name: string; staffCount: number; subjectCount: number };

export function DepartmentsPanel({ departments, canManage }: { departments: Department[]; canManage: boolean }) {
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Department | null>(null);

  const adder = canManage ? (
    <InlineAdd
      ariaLabel="New department name"
      placeholder="e.g. Science"
      onAdd={(name) => runAndToast(createDepartment({ name }))}
      className="w-full max-w-sm"
    />
  ) : null;

  return (
    <Panel
      title="Departments"
      description="Group staff and subjects — e.g. Science, Languages, Sports."
      flush={departments.length > 0}
    >
      {departments.length === 0 ? (
        <EmptyState icon={Network} title="No departments yet" description="Optional, but handy for grouping staff and subjects." action={adder} bordered={false} />
      ) : (
        <>
          <ul className="divide-y">
            {departments.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{d.name}</p>
                  <Meta items={[plural(d.staffCount, "staff member"), plural(d.subjectCount, "subject")]} />
                </div>
                {canManage ? (
                  <RowMenu
                    label={d.name}
                    actions={[
                      { label: "Rename", icon: Pencil, onSelect: () => setEditing({ id: d.id, name: d.name }) },
                      "separator",
                      { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleting(d) },
                    ]}
                  />
                ) : null}
              </li>
            ))}
          </ul>
          {adder ? <div className="border-t px-4 py-3 sm:px-5">{adder}</div> : null}
        </>
      )}

      <EditDialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title="Rename department"
        onSubmit={() => (editing?.name.trim() ? updateDepartment(editing.id, { name: editing.name.trim() }) : null)}
      >
        <Field label="Name" htmlFor="dept-name">
          <Input id="dept-name" value={editing?.name ?? ""} autoFocus onChange={(e) => editing && setEditing({ ...editing, name: e.target.value })} />
        </Field>
      </EditDialog>

      <ConfirmDelete
        target={deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? "department"}?`}
        description={
          deleting && (deleting.staffCount || deleting.subjectCount)
            ? `${[deleting.staffCount ? plural(deleting.staffCount, "staff member") : null, deleting.subjectCount ? plural(deleting.subjectCount, "subject") : null]
                .filter(Boolean)
                .join(" and ")} will stay, just without a department.`
            : "Nothing is assigned to it."
        }
        action={() => deleteDepartment(deleting!.id)}
      />
    </Panel>
  );
}
