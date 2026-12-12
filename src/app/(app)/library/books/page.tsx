import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { availableCopies, bookListWhere, classesLabel } from "@/lib/library";
import { createBook, deleteBook, issueBook, updateBook } from "@/actions/library";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { ConfirmActionButton } from "@/components/transport/confirm-action-button";
import { LibraryTabs } from "@/components/library/library-tabs";
import { LibrarySearch } from "@/components/library/library-search";
import { bookFields, issueFields } from "@/components/library/fields";
import { Button } from "@/components/ui/button";
import { BookOpen, Download, Library, Upload } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

export default async function LibraryBooksPage({ searchParams }: PageProps<"/library/books">) {
  const session = await requirePermission("library.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "library.manage");

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const section = typeof sp.section === "string" ? sp.section : "ALL";
  const classId = typeof sp.class === "string" ? sp.class : "ALL";
  const page = Math.max(1, Number(sp.page) || 1);

  const where = bookListWhere(schoolId, { q, section, classId });

  const [books, total, sections, classes] = await Promise.all([
    prisma.libraryBook.findMany({
      where,
      include: {
        section: { select: { name: true } },
        classes: { select: { id: true, name: true, order: true }, orderBy: { order: "asc" } },
        _count: { select: { loans: { where: { status: "ISSUED" } } } },
      },
      orderBy: { title: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.libraryBook.count({ where }),
    prisma.librarySection.findMany({ where: { schoolId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.schoolClass.findMany({ where: { schoolId }, select: { id: true, name: true }, orderBy: { order: "asc" } }),
  ]);
  const sectionOptions = sections.map((s) => ({ value: s.id, label: s.name }));
  const classOptions = classes.map((c) => ({ value: c.id, label: c.name }));
  const fields = bookFields(sectionOptions, classOptions);
  const exportQuery = new URLSearchParams({
    type: "books",
    ...(q ? { q } : {}),
    ...(section !== "ALL" ? { section } : {}),
    ...(classId !== "ALL" ? { class: classId } : {}),
  }).toString();
  const filteredClass = classes.find((c) => c.id === classId);

  const buildHref = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (section !== "ALL") params.set("section", section);
    if (classId !== "ALL") params.set("class", classId);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/library/books?${qs}` : "/library/books";
  };

  const rows = books.map((b) => ({ ...b, available: availableCopies(b.totalCopies, b._count.loans) }));

  const actions = (b: (typeof rows)[number]) =>
    canManage ? (
      <div className="flex shrink-0 items-center justify-end gap-1">
        {b.available > 0 ? (
          <FormDialog
            title={`Issue "${b.title}"`}
            mode="edit"
            triggerLabel="Issue"
            submitLabel="Issue"
            fields={issueFields}
            initial={{ borrowerType: "STUDENT" }}
            action={issueBook.bind(null, b.id)}
          />
        ) : null}
        <FormDialog
          title={`Edit "${b.title}"`}
          mode="edit"
          fields={fields}
          initial={{
            title: b.title,
            author: b.author,
            isbn: b.isbn ?? "",
            totalCopies: String(b.totalCopies),
            sectionId: b.sectionId ?? "",
            classIds: b.classes.map((c) => c.id).join(","),
            shelf: b.shelf ?? "",
            publisher: b.publisher ?? "",
          }}
          action={updateBook.bind(null, b.id)}
        />
        <ConfirmActionButton label="Remove book" confirmMessage={`Remove "${b.title}" from the catalogue? Its past loan records go with it.`} action={deleteBook.bind(null, b.id)} />
      </div>
    ) : null;

  const copies = (b: (typeof rows)[number]) => (
    <span className={cn("tabular-nums", b.available === 0 && "font-medium text-destructive")}>
      {b.available}/{b.totalCopies}
    </span>
  );

  return (
    <div>
      <PageHeader
        title="Library"
        description="The catalogue: add books and lend them out."
        icon={Library}
        actions={
          <>
            {canManage ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/library/import?type=books">
                  <Upload className="h-4 w-4" /> Import
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <a href={`/api/library/export?${exportQuery}`}>
                <Download className="h-4 w-4" /> Export
              </a>
            </Button>
            {canManage ? <FormDialog title="Add book" mode="add" addLabel="Add book" fields={fields} initial={{ totalCopies: "1" }} action={createBook} /> : null}
          </>
        }
      />
      <LibraryTabs active="books" />

      <LibrarySearch
        placeholder="Search title, author or ISBN"
        filters={[
          ...(sections.length > 0
            ? [{ key: "section", label: "Section", options: [{ value: "ALL", label: "All sections" }, ...sectionOptions, { value: "NONE", label: "No section" }] }]
            : []),
          ...(classes.length > 0 ? [{ key: "class", label: "Class", options: [{ value: "ALL", label: "All classes" }, ...classOptions] }] : []),
        ]}
      />
      {filteredClass && rows.length > 0 ? (
        <p className="-mt-2 mb-3 text-xs text-muted-foreground">Books for {filteredClass.name}, plus books meant for every class.</p>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={q || section !== "ALL" || classId !== "ALL" ? "No matching books" : "The catalogue is empty"}
          description={canManage ? "Add your books one by one, or import your existing catalogue from Excel." : "Books added by the librarian will appear here."}
        />
      ) : (
        <>
          <ul className="surface divide-y overflow-hidden md:hidden">
            {rows.map((b) => (
              <li key={b.id} className="space-y-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[0.9375rem] font-medium">{b.title}</p>
                  <p className="truncate text-[0.8125rem] text-muted-foreground">
                    {b.author}
                    {b.section ? ` · ${b.section.name}` : ""}
                    {b.shelf ? ` · Shelf ${b.shelf}` : ""}
                  </p>
                  <p className="truncate text-[0.8125rem] text-muted-foreground">{classesLabel(b.classes)}</p>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[0.8125rem] text-muted-foreground">{copies(b)} available</p>
                  {actions(b)}
                </div>
              </li>
            ))}
          </ul>

          <div className="surface overflow-hidden max-md:hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>ISBN</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Shelf</TableHead>
                  <TableHead className="text-right">Available</TableHead>
                  {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-medium">
                      {b.title}
                      <span className="block text-xs font-normal text-muted-foreground">{b.author}</span>
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{b.isbn ?? "—"}</TableCell>
                    <TableCell>{b.section?.name ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className={b.classes.length ? undefined : "text-muted-foreground"}>{classesLabel(b.classes)}</TableCell>
                    <TableCell>{b.shelf ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="text-right">{copies(b)}</TableCell>
                    {canManage ? <TableCell>{actions(b)}</TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar page={page} totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))} totalItems={total} pageSize={PAGE_SIZE} buildHref={buildHref} />
        </>
      )}
    </div>
  );
}
