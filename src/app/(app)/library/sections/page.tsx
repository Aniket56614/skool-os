import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { createSection, deleteSection, updateSection } from "@/actions/library";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { LibraryTabs } from "@/components/library/library-tabs";
import { sectionFields } from "@/components/library/fields";
import { ChevronRight, Library, LibraryBig } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function LibrarySectionsPage() {
  const session = await requirePermission("library.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "library.manage");

  const [sections, copies, unsorted] = await Promise.all([
    prisma.librarySection.findMany({ where: { schoolId }, include: { _count: { select: { books: true } } }, orderBy: { name: "asc" } }),
    prisma.libraryBook.groupBy({ by: ["sectionId"], where: { schoolId }, _sum: { totalCopies: true } }),
    prisma.libraryBook.count({ where: { schoolId, sectionId: null } }),
  ]);
  const copiesBy = new Map(copies.map((c) => [c.sectionId, c._sum.totalCopies ?? 0]));

  return (
    <div>
      <PageHeader
        title="Library"
        description="Sections of the library and the books in each."
        icon={Library}
        actions={canManage ? <FormDialog title="Add section" mode="add" addLabel="Add section" fields={sectionFields} action={createSection} /> : undefined}
      />
      <LibraryTabs active="sections" />

      {sections.length === 0 ? (
        <EmptyState
          icon={LibraryBig}
          title="No sections yet"
          description={canManage ? "Split the library into sections such as Fiction, Reference or Science, then file each book under one." : "Sections added by the librarian will appear here."}
        />
      ) : (
        <ul className="surface divide-y overflow-hidden">
          {sections.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <Link href={`/library/books?section=${s.id}`} className="group flex min-w-0 flex-1 items-center gap-3 outline-none">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.9375rem] font-medium group-hover:underline">{s.name}</p>
                  <p className="truncate text-[0.8125rem] text-muted-foreground">
                    {s._count.books} title{s._count.books === 1 ? "" : "s"} · {copiesBy.get(s.id) ?? 0} copies
                    {s.location ? ` · ${s.location}` : ""}
                  </p>
                  {s.description ? <p className="truncate text-xs text-subtle-foreground">{s.description}</p> : null}
                </div>
                <ChevronRight className="size-4 shrink-0 text-subtle-foreground" />
              </Link>
              {canManage ? (
                <div className="flex shrink-0 gap-1">
                  <FormDialog
                    title={`Edit ${s.name}`}
                    mode="edit"
                    fields={sectionFields}
                    initial={{ name: s.name, location: s.location ?? "", description: s.description ?? "" }}
                    action={updateSection.bind(null, s.id)}
                  />
                  <ConfirmActionButton
                    label="Delete section"
                    confirmMessage={`Delete the ${s.name} section? Its ${s._count.books} books stay in the catalogue without a section.`}
                    action={deleteSection.bind(null, s.id)}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {unsorted > 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          <Link href="/library/books?section=NONE" className="underline underline-offset-2">
            {unsorted} title{unsorted === 1 ? "" : "s"}
          </Link>{" "}
          {unsorted === 1 ? "isn't" : "aren't"} in any section yet.
        </p>
      ) : null}
    </div>
  );
}
