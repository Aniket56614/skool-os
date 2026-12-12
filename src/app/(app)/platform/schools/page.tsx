import Link from "next/link";
import { format } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { roleCan } from "@/lib/rbac";
import { healthFor, limitsNearlyFull, onboardingFor, storageUsedBytes, type HealthLabel } from "@/lib/platform-insights";
import type { Tone } from "@/lib/tones";
import { prisma } from "@/lib/db";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/shared/empty-state";
import { CreateSchoolDialog } from "@/components/platform/create-school-dialog";
import { ToggleSchoolActiveButton } from "@/components/platform/toggle-school-active-button";
import { DeleteSchoolButton } from "@/components/platform/delete-school-button";
import { SchoolPlanSelect } from "@/components/platform/school-plan-select";
import { Fact, MetaPill, Meter, PlatformSection, ROW_FX } from "@/components/platform/platform-ui";
import { BulkBar, BulkCheckbox, BulkSelection, SelectAllCheckbox } from "@/components/platform/schools-bulk";
import { RememberFilters, RememberSchoolList } from "@/components/platform/list-memory";
import { SavedViewsBar } from "@/components/platform/saved-views";
import { rememberedFilters } from "@/lib/remembered-filters";
import type { BriefItem } from "@/components/dashboard/dashboard-hero";
import { FlatStats, PlatformHero } from "@/components/platform/page-hero";
import { GATED_MODULES, PLAN_DESCRIPTIONS, PLAN_LABELS, PLAN_MODULES, SCHOOL_PLANS, isPlanLapsed, schoolLimits } from "@/lib/plans";
import { Check, ChevronDown, ChevronRight, Download, School, Search } from "lucide-react";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function withLimit(used: number, limit: number | null) {
  return limit === null ? used.toLocaleString("en-IN") : `${used.toLocaleString("en-IN")} / ${limit.toLocaleString("en-IN")}`;
}

const HEALTH_TONES: Record<HealthLabel, Tone> = { Healthy: "success", Watch: "warning", "At risk": "danger", New: "neutral" };

const STATUS_FILTERS = [
  { value: "", label: "Any status" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "trial", label: "On trial" },
  { value: "lapsed", label: "Plan lapsed" },
  { value: "ending", label: "Plan ends within 30 days" },
  { value: "near-limit", label: "Near a limit" },
  { value: "at-risk", label: "Health at risk" },
  { value: "read-only", label: "In maintenance" },
] as const;

const FILTER_KEYS = ["q", "tag", "plan", "status"] as const;

/** Built-in views, shown before the Super Admin's own saved ones. */
const PRESET_VIEWS = [
  { id: null, name: "On trial", query: "status=trial" },
  { id: null, name: "Ending within 30 days", query: "status=ending" },
  { id: null, name: "Near a limit", query: "status=near-limit" },
  { id: null, name: "Health at risk", query: "status=at-risk" },
];

const SELECT_CLASS =
  "h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export default async function PlatformSchoolsPage({ searchParams }: PageProps<"/platform/schools">) {
  const session = await requirePermission("platform.manageSchools");
  const canEdit = roleCan(session, "platform.editSchools");
  const canPlans = roleCan(session, "platform.plans");
  const canAnnounce = roleCan(session, "platform.announce");
  const sp = await searchParams;
  // Filters come from the URL, or from the last visit when the URL has none.
  const filters = await rememberedFilters("schools", sp, FILTER_KEYS);
  const q = filters.params.q?.trim().toLowerCase() ?? "";
  const tag = filters.params.tag ?? "";
  const planFilter = filters.params.plan && SCHOOL_PLANS.includes(filters.params.plan as never) ? filters.params.plan : "";
  const status = filters.params.status ?? "";
  const savedViews = await prisma.savedView.findMany({ where: { userId: session.userId, scope: "schools" }, orderBy: { createdAt: "asc" } });

  const schools = await prisma.school.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { students: { where: { status: "ACTIVE" } }, staff: { where: { employmentStatus: "ACTIVE" } } } },
    },
  });
  // One after another: each runs a few grouped queries in parallel itself (the pooler is small).
  const onboarding = schools.length ? await onboardingFor(schools.map((s) => s.id)) : new Map();
  const health = schools.length ? await healthFor(schools) : new Map();
  const storage = schools.length ? await storageUsedBytes() : new Map<string, number>();

  const now = new Date();
  const nearLimit = new Map(
    schools.map((s) => [s.id, limitsNearlyFull(s, { students: s._count.students, staff: s._count.staff, storageBytes: storage.get(s.id) ?? 0 })])
  );
  const allTags = [...new Set(schools.flatMap((s) => s.tags))].sort();

  const shown = schools.filter((s) => {
    if (q && ![s.name, s.city, s.state, s.slug, s.email].some((v) => v?.toLowerCase().includes(q))) return false;
    if (tag && !s.tags.includes(tag)) return false;
    if (planFilter && s.plan !== planFilter) return false;
    switch (status) {
      case "active":
        return s.isActive;
      case "inactive":
        return !s.isActive;
      case "trial":
        return s.isActive && s.planIsTrial && !isPlanLapsed(s, now);
      case "lapsed":
        return s.isActive && isPlanLapsed(s, now);
      case "ending":
        return s.isActive && !!s.planExpiresAt && !isPlanLapsed(s, now) && s.planExpiresAt.getTime() - now.getTime() <= 30 * 86_400_000;
      case "near-limit":
        return (nearLimit.get(s.id)?.length ?? 0) > 0;
      case "at-risk":
        return health.get(s.id)?.label === "At risk";
      case "read-only":
        return !!s.readOnlyUntil && s.readOnlyUntil > now;
      default:
        return true;
    }
  });
  const filtered = !!(q || tag || planFilter || status);

  const active = schools.filter((s) => s.isActive).length;
  const trials = schools.filter((s) => s.isActive && s.planIsTrial && !isPlanLapsed(s)).length;
  const atRisk = schools.filter((s) => health.get(s.id)?.label === "At risk").length;
  const nearLimitCount = schools.filter((s) => s.isActive && (nearLimit.get(s.id)?.length ?? 0) > 0).length;

  const lapsedCount = schools.filter((s) => s.isActive && isPlanLapsed(s, now)).length;
  const endingCount = schools.filter((s) => s.isActive && s.planExpiresAt && !isPlanLapsed(s, now) && s.planExpiresAt.getTime() - now.getTime() <= 30 * 86_400_000).length;
  const students = schools.reduce((n, s) => n + (s.isActive ? s._count.students : 0), 0);
  const staff = schools.reduce((n, s) => n + (s.isActive ? s._count.staff : 0), 0);
  const chips: BriefItem[] = [
    ...(lapsedCount ? [{ value: String(lapsedCount), label: lapsedCount === 1 ? "plan lapsed" : "plans lapsed", href: "/platform/schools?status=lapsed", tone: "rose" as const }] : []),
    ...(atRisk ? [{ value: String(atRisk), label: "health at risk", href: "/platform/schools?status=at-risk", tone: "rose" as const }] : []),
    ...(endingCount ? [{ value: String(endingCount), label: endingCount === 1 ? "plan ends within 30 days" : "plans end within 30 days", href: "/platform/schools?status=ending", tone: "amber" as const }] : []),
    ...(nearLimitCount ? [{ value: String(nearLimitCount), label: "near a plan limit", href: "/platform/schools?status=near-limit", tone: "amber" as const }] : []),
    ...(trials ? [{ value: String(trials), label: "on trial", href: "/platform/schools?status=trial", tone: "blue" as const }] : []),
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      <PlatformHero
        title={schools.length ? `${active} active school${active === 1 ? "" : "s"}.` : "No schools yet."}
        description="Every school on the platform: plan, usage, setup progress and health. Tick schools to change many at once."
        chips={schools.length ? chips : undefined}
        emptyChip="Every school is healthy and paid up"
        actions={
          schools.length > 0 ? (
            <>
              <Button asChild size="sm" variant="ghost">
                <a href="/api/platform/schools/csv" download>
                  <Download /> Export CSV
                </a>
              </Button>
              {canEdit ? (
                <>
                  <Button asChild size="sm" variant="ghost">
                    <Link href="/platform/schools/restore">Restore deleted</Link>
                  </Button>
                  <CreateSchoolDialog defaultOpen={sp.new === "1"} />
                </>
              ) : null}
            </>
          ) : null
        }
      />

      {schools.length > 0 ? (
        <FlatStats
          className="!mt-0 mb-10"
          label="Schools summary"
          stats={[
            { label: "Active schools", value: active.toLocaleString("en-IN"), note: `${schools.length - active} inactive · ${schools.length} total` },
            { label: "On trial", value: trials.toLocaleString("en-IN"), note: "trial plan running" },
            { label: "Active students", value: students.toLocaleString("en-IN"), note: "across active schools" },
            { label: "Active staff", value: staff.toLocaleString("en-IN"), note: "across active schools" },
          ]}
        />
      ) : null}

      {schools.length === 0 ? (
        <EmptyState icon={School} title="No schools yet" description="Onboard your first school to get started." action={canEdit ? <CreateSchoolDialog defaultOpen={sp.new === "1"} /> : null} />
      ) : (
        <BulkSelection ids={shown.map((s) => s.id)}>
          <RememberFilters scope="schools" query={filters.query} reset={!!sp.reset} />
          <RememberSchoolList ids={shown.map((s) => s.id)} label={filtered ? "Filtered schools" : "All schools"} />
          <div className="space-y-3">
          <SavedViewsBar presets={PRESET_VIEWS} views={savedViews.map((v) => ({ id: v.id, name: v.name, query: v.query }))} current={filters.query} />
          <form className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center" role="search" aria-label="Filter schools">
            <div className="relative lg:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input name="q" defaultValue={q} placeholder="Name, city or email" aria-label="Search schools" className="pl-9" />
            </div>
            <select name="status" defaultValue={status} aria-label="Status" className={SELECT_CLASS}>
              {STATUS_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <select name="plan" defaultValue={planFilter} aria-label="Plan" className={SELECT_CLASS}>
              <option value="">Any plan</option>
              {SCHOOL_PLANS.map((p) => (
                <option key={p} value={p}>
                  {PLAN_LABELS[p]}
                </option>
              ))}
            </select>
            {allTags.length > 0 ? (
              <select name="tag" defaultValue={tag} aria-label="Tag" className={SELECT_CLASS}>
                <option value="">Any tag</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            ) : null}
            <div className="flex gap-2">
              <Button type="submit" size="sm" variant="outline">
                Filter
              </Button>
              {filtered ? (
                <Button asChild size="sm" variant="ghost">
                  <Link href="/platform/schools?reset=1">Clear</Link>
                </Button>
              ) : null}
            </div>
          </form>
          {filters.remembered ? (
            <p className="text-xs text-subtle-foreground">
              Showing your filters from last time.{" "}
              <Link href="/platform/schools?reset=1" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Show all schools
              </Link>
            </p>
          ) : null}
          </div>

          <PlatformSection
            flush
            title={filtered ? "Matching schools" : "All schools"}
            count={filtered ? `${shown.length} of ${schools.length}` : schools.length}
            action={shown.length > 0 ? <SelectAllCheckbox /> : null}
          >
            {shown.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">No schools match these filters.</p>
            ) : (
              <ul className="divide-y divide-border">
                {shown.map((s) => {
                  const h = health.get(s.id);
                  const ob = onboarding.get(s.id) ?? { completed: 0, total: 8 };
                  const limits = schoolLimits(s);
                  const lapsed = isPlanLapsed(s);
                  const full = nearLimit.get(s.id) ?? [];
                  return (
                    <li
                      key={s.id}
                      className={cn(
                        "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-4 px-4 py-4 sm:px-5 xl:grid-cols-[auto_minmax(0,1.15fr)_minmax(0,2fr)_auto] xl:items-center xl:gap-x-6",
                        ROW_FX
                      )}
                    >
                      <div className="pt-1 xl:pt-0">
                        <BulkCheckbox id={s.id} label={s.name} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <Link href={`/platform/schools/${s.id}`} className="font-heading text-[0.9375rem] font-semibold wrap-anywhere hover:text-primary hover:underline">
                            {s.name}
                          </Link>
                          <Link href={`/platform/schools/${s.id}`} aria-hidden tabIndex={-1} className="-mr-1 flex size-7 shrink-0 items-center justify-center text-subtle-foreground sm:hidden">
                            <ChevronRight className="size-4" />
                          </Link>
                        </div>
                        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground wrap-anywhere">
                          {[s.city, s.state].filter(Boolean).join(", ") || `/${s.slug}`}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {s.deletionScheduledAt ? (
                            <StatusBadge status="DELETING" label={`Deleting ${format(s.deletionScheduledAt, "d MMM")}`} tone="danger" />
                          ) : (
                            <StatusBadge status={s.isActive ? "ACTIVE" : "INACTIVE"} label={s.isActive ? "Active" : "Inactive"} />
                          )}
                          {h ? (
                            <StatusBadge status={h.label} label={h.label === "New" ? "New" : `Health ${h.score} · ${h.label}`} tone={HEALTH_TONES[h.label as HealthLabel]} />
                          ) : null}
                          {full.length ? (
                            <MetaPill tone="danger">
                              {full.map((l) => `${l.label} ${l.pct}%`).join(" · ")}
                            </MetaPill>
                          ) : null}
                          {s.tags.map((t) => (
                            <Link key={t} href={`/platform/schools?tag=${encodeURIComponent(t)}`} className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground hover:border-border-strong hover:text-foreground">
                              {t}
                            </Link>
                          ))}
                        </div>
                        {/* Phones: one line of facts instead of the grid and buttons below. */}
                        <p className="mt-2 text-[0.8125rem] text-muted-foreground sm:hidden">
                          {[
                            `${s._count.students.toLocaleString("en-IN")} students`,
                            `${s._count.staff.toLocaleString("en-IN")} staff`,
                            `setup ${ob.completed}/${ob.total}`,
                            `${PLAN_LABELS[s.plan]}${s.planIsTrial ? " trial" : ""}${s.planExpiresAt ? `, ${lapsed ? "lapsed" : "ends"} ${format(s.planExpiresAt, "d MMM")}` : ""}`,
                          ].join(" · ")}
                        </p>
                      </div>

                      <div className="col-start-2 grid grid-cols-2 gap-x-4 gap-y-3 max-sm:hidden sm:grid-cols-4 xl:col-start-auto">
                        <Fact label="Students">{withLimit(s._count.students, limits.students)}</Fact>
                        <Fact label="Staff">{withLimit(s._count.staff, limits.staff)}</Fact>
                        <Fact label="Setup">
                          {ob.completed}/{ob.total}
                          <Meter value={ob.completed} max={ob.total} danger={101} className="mt-1.5 max-w-24" />
                        </Fact>
                        <Fact label="Plan">
                          {canPlans ? <SchoolPlanSelect schoolId={s.id} schoolName={s.name} plan={s.plan} /> : PLAN_LABELS[s.plan]}
                          {s.planIsTrial || s.planExpiresAt ? (
                            <p className={cn("mt-1 text-xs", lapsed ? "text-destructive" : "text-muted-foreground")}>
                              {s.planIsTrial ? "Trial" : "Plan"}
                              {s.planExpiresAt ? ` ${lapsed ? "lapsed" : "ends"} ${format(s.planExpiresAt, "d MMM yyyy")}` : ""}
                            </p>
                          ) : null}
                        </Fact>
                      </div>

                      <div className="col-start-2 hidden gap-2 sm:flex sm:flex-wrap xl:col-start-auto xl:justify-end">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/platform/schools/${s.id}`}>Manage</Link>
                        </Button>
                        {canEdit && !s.deletionScheduledAt ? <ToggleSchoolActiveButton schoolId={s.id} isActive={s.isActive} /> : null}
                        {canEdit && !s.isActive && !s.deletionScheduledAt ? <DeleteSchoolButton schoolId={s.id} schoolName={s.name} /> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </PlatformSection>

          <BulkBar canPlans={canPlans} canAnnounce={canAnnounce} modules={GATED_MODULES.map((m) => ({ key: m.key, label: m.label }))} tags={allTags} />
        </BulkSelection>
      )}

      <details className="group surface overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:px-5 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="text-heading">Compare plans</span>
            <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">What Basic, Standard and Advanced include. Each includes everything in the plans before it.</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden />
        </summary>
        <div className="grid grid-cols-1 gap-4 border-t p-4 sm:p-5 md:grid-cols-3">
          {SCHOOL_PLANS.map((plan) => {
            const count = schools.filter((s) => s.plan === plan).length;
            return (
              <div key={plan} className="rounded-xl border p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-heading">{PLAN_LABELS[plan]}</h3>
                  <span className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                    {count} school{count === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="mt-1 text-[0.8125rem] text-muted-foreground">{PLAN_DESCRIPTIONS[plan]}</p>
                <ul className="mt-4 space-y-2 border-t pt-4 text-sm">
                  {PLAN_MODULES.filter((m) => m.plan === plan).map((m) => (
                    <li key={m.label} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                      {m.label}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}
