import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { ROLE_LABELS } from "@/lib/rbac";
import type { AuditAction, Prisma, UserRole } from "@prisma/client";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { StatusBadge } from "@/components/shared/status-badge";
import { AuditFilters } from "@/components/audit/audit-filters";
import type { Tone } from "@/lib/tones";
import { History } from "lucide-react";

const PAGE_SIZE = 25;

const ACTIONS: Record<AuditAction, { label: string; tone: Tone }> = {
  CREATE: { label: "Created", tone: "emerald" },
  UPDATE: { label: "Updated", tone: "blue" },
  DELETE: { label: "Deleted", tone: "rose" },
};

/** Columns that are bookkeeping rather than content; left out of created/deleted value lists. */
const HIDDEN_FIELDS = new Set(["id", "schoolId", "createdAt", "updatedAt"]);

/** "StudentFeeItem" → "Student fee item", "concessionAmount" → "Concession amount". */
function humanize(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Start of the "last N days" window. */
function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function formatValue(value: Prisma.JsonValue | undefined, timeZone: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return value.toLocaleString("en-IN");
  if (Array.isArray(value)) return value.length ? value.map((v) => formatValue(v, timeZone)).join(", ") : "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) {
    const date = new Date(value);
    // Date-only columns are stored at UTC midnight; show those without a time.
    return value.endsWith("T00:00:00.000Z")
      ? date.toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })
      : date.toLocaleString("en-IN", { timeZone, dateStyle: "medium", timeStyle: "short" });
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function asRecord(value: Prisma.JsonValue | null): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export default async function AuditLogPage({ searchParams }: PageProps<"/audit-log">) {
  const session = await requirePermission("audit.view");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const sp = await searchParams;

  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const area = typeof sp.area === "string" ? sp.area : "ALL";
  const action = typeof sp.action === "string" && sp.action in ACTIONS ? (sp.action as AuditAction) : null;
  const user = typeof sp.user === "string" ? sp.user : "ALL";
  const days = Number(sp.days) || 0;
  const page = Math.max(1, Number(sp.page) || 1);

  const where: Prisma.AuditLogWhereInput = {
    schoolId,
    ...(area !== "ALL" ? { entityType: area } : {}),
    ...(action ? { action } : {}),
    ...(user !== "ALL" ? { userId: user } : {}),
    ...(days > 0 ? { createdAt: { gte: daysAgo(days) } } : {}),
    ...(q
      ? {
          OR: [
            { entityLabel: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
            { userName: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [entries, total, areas, actors, school] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where: { schoolId }, distinct: ["entityType"], select: { entityType: true } }),
    prisma.auditLog.findMany({
      where: { schoolId, userId: { not: null } },
      distinct: ["userId"],
      orderBy: { createdAt: "desc" },
      select: { userId: true, userName: true },
    }),
    prisma.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }),
  ]);
  const timeZone = school?.timezone ?? "Asia/Kolkata";
  const filtered = q || area !== "ALL" || action || user !== "ALL" || days > 0;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  function buildHref(p: number) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(sp)) if (typeof value === "string" && key !== "page") params.set(key, value);
    if (p !== 1) params.set("page", String(p));
    return `/audit-log?${params.toString()}`;
  }

  return (
    <div>
      <PageHeader
        icon={History}
        tone="violet"
        title="Audit Log"
        description="Every record created, changed or deleted, and who did it. Views, sign-ins and sign-outs are not recorded."
      />

      <div className="mb-3">
        <AuditFilters
          areas={areas
            .map((a) => ({ value: a.entityType, label: humanize(a.entityType) }))
            .sort((a, b) => a.label.localeCompare(b.label))}
          users={actors.map((a) => ({ value: a.userId!, label: a.userName }))}
        />
      </div>

      {entries.length === 0 ? (
        <EmptyState
          icon={History}
          tone="violet"
          title={filtered ? "No changes match these filters" : "No changes recorded yet"}
          description={
            filtered
              ? "Try a different search, or clear the filters."
              : "Changes to fees, marks, students, staff and settings will appear here as they happen."
          }
        />
      ) : (
        <ol className="surface divide-y divide-border overflow-hidden">
          {entries.map((entry) => {
            const meta = ACTIONS[entry.action];
            const before = asRecord(entry.previousValue);
            const after = asRecord(entry.newValue);
            const changedFields = entry.action === "UPDATE" ? Object.keys(after) : [];
            const snapshot = entry.action === "DELETE" ? before : after;
            const snapshotFields = entry.action === "UPDATE" ? [] : Object.keys(snapshot).filter((k) => !HIDDEN_FIELDS.has(k));
            const role = ROLE_LABELS[entry.userRole as UserRole] ?? entry.userRole;

            return (
              <li key={entry.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:gap-4">
                <div className="shrink-0 sm:w-24">
                  <StatusBadge status={entry.action} label={meta.label} tone={meta.tone} />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span className="text-muted-foreground">{humanize(entry.entityType)}</span>
                    {entry.entityLabel ? <span className="font-medium"> · {entry.entityLabel}</span> : null}
                  </p>
                  {entry.description ? <p className="mt-0.5 text-sm text-muted-foreground">{entry.description}</p> : null}

                  {changedFields.length > 0 ? (
                    <dl className="mt-2 grid gap-1 text-[0.8125rem]">
                      {changedFields.map((field) => (
                        <div key={field} className="flex flex-wrap items-baseline gap-x-2">
                          <dt className="text-muted-foreground">{humanize(field)}:</dt>
                          <dd className="min-w-0 wrap-anywhere">
                            <span className="text-muted-foreground line-through decoration-muted-foreground/50">
                              {formatValue(before[field], timeZone)}
                            </span>
                            <span aria-label="changed to" className="px-1.5 text-subtle-foreground">
                              →
                            </span>
                            <span className="font-medium">{formatValue(after[field], timeZone)}</span>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}

                  {snapshotFields.length > 0 ? (
                    <details className="mt-1.5 text-[0.8125rem]">
                      <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
                        {entry.action === "DELETE" ? "Values when deleted" : "Values"}
                      </summary>
                      <dl className="mt-1.5 grid gap-1 sm:grid-cols-2">
                        {snapshotFields.map((field) => (
                          <div key={field} className="flex min-w-0 gap-2">
                            <dt className="shrink-0 text-muted-foreground">{humanize(field)}:</dt>
                            <dd className="min-w-0 wrap-anywhere">{formatValue(snapshot[field], timeZone)}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  ) : null}
                </div>

                <div className="shrink-0 text-[0.8125rem] sm:w-48 sm:text-right">
                  <p className="font-medium">{entry.userName}</p>
                  <p className="text-muted-foreground">
                    {role}
                    {entry.impersonatorId ? " · via View As" : ""}
                  </p>
                  <time dateTime={entry.createdAt.toISOString()} className="text-muted-foreground">
                    {entry.createdAt.toLocaleString("en-IN", { timeZone, dateStyle: "medium", timeStyle: "short" })}
                  </time>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <PaginationBar page={page} totalPages={totalPages} totalItems={total} pageSize={PAGE_SIZE} buildHref={buildHref} />
    </div>
  );
}
