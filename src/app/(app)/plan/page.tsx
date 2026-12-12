import Link from "next/link";
import { format } from "date-fns";
import { Check, Crown, FileText, Lock } from "lucide-react";
import { requireUser } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan, type Permission } from "@/lib/rbac";
import { GATED_MODULES, PLAN_DESCRIPTIONS, PLAN_LABELS, PLAN_MODULES, SCHOOL_PLANS, isPlanLapsed, planIncludes, schoolLimits } from "@/lib/plans";
import { countActive } from "@/lib/school-limits";
import { formatInr } from "@/lib/billing";
import { invoiceTotal } from "@/lib/invoice-tax";
import { getPlatformSettings } from "@/lib/platform-settings";
import { invoicePaymentOpen, loadPlatformGateway } from "@/lib/payments/platform-gateway";
import { manualPayDetails } from "@/lib/invoice-pay-details";
import { UpgradeRequestButton } from "@/components/plan/upgrade-request";
import { PayInvoiceButton } from "@/components/plan/pay-invoice-button";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * What the school's plan includes. Pages for modules outside it send people
 * here (`?locked=<permission>`), so it opens by saying what was locked.
 */
export default async function PlanPage({ searchParams }: PageProps<"/plan">) {
  const session = await requireUser();
  if (!session.schoolId) {
    return (
      <div>
        <PageHeader icon={Crown} title="Plans" description="Plans apply to schools. Manage them from the Schools page." />
      </div>
    );
  }
  const sp = await searchParams;
  const lockedPermission = typeof sp.locked === "string" ? (sp.locked as Permission) : null;
  const lockedModule = lockedPermission ? PLAN_MODULES.find((m) => m.permissions.includes(lockedPermission)) : undefined;

  const school = await prisma.school.findUniqueOrThrow({
    where: { id: session.schoolId },
    select: { plan: true, planIsTrial: true, planExpiresAt: true, extraModules: true, disabledModules: true, maxStudents: true, maxStaff: true, maxStorageMb: true },
  });
  const modules = new Set(session.modules ?? []);
  const lapsed = isPlanLapsed(school);
  const isOn = (m: (typeof PLAN_MODULES)[number]) => m.permissions.length === 0 || modules.has(m.key);
  const canAsk = roleCan(session, "support.tickets");
  const canPay = roleCan(session, "school.manage");

  // Leaders also see how full the plan is, their invoices, and can ask for more.
  const limits = schoolLimits(school);
  const [students, staff, storage, invoices] = canAsk
    ? await Promise.all([
        countActive(session.schoolId, "students"),
        countActive(session.schoolId, "staff"),
        prisma.attachment.aggregate({ where: { schoolId: session.schoolId }, _sum: { fileSize: true } }),
        prisma.invoice.findMany({ where: { schoolId: session.schoolId, status: { not: "VOID" } }, orderBy: { createdAt: "desc" }, take: 12 }),
      ])
    : [0, 0, null, []];
  // How an unpaid invoice can be paid: online through Skool OS's Razorpay, or by hand to its bank/UPI.
  const hasUnpaid = invoices.some((i) => i.status === "UNPAID");
  const [gateway, settings] = hasUnpaid ? await Promise.all([loadPlatformGateway(), getPlatformSettings()]) : [null, null];
  const payOnline = canPay && invoicePaymentOpen(gateway, session);
  const payDetails = settings ? manualPayDetails(settings) : [];
  const usage = [
    { label: "Active students", used: students, limit: limits.students },
    { label: "Active staff", used: staff, limit: limits.staff },
    { label: "File storage (MB)", used: Math.round((storage?._sum.fileSize ?? 0) / 1024 / 1024), limit: limits.storageMb },
  ];
  const biggerPlans = SCHOOL_PLANS.filter((p) => !planIncludes(school.plan, p)).map((p) => ({ value: p, label: `${PLAN_LABELS[p]} plan`, hint: PLAN_DESCRIPTIONS[p] }));
  const missingModules = GATED_MODULES.filter((m) => !modules.has(m.key)).map((m) => ({ value: m.key, label: m.label }));
  const today = new Date();

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Crown}
        tone="blue"
        title="Your plan"
        description={`${PLAN_LABELS[school.plan]}${school.planIsTrial ? " trial" : ""}${
          school.planExpiresAt ? ` · ${lapsed ? "ended" : "runs until"} ${format(school.planExpiresAt, "d MMM yyyy")}` : ""
        }${lapsed ? " · on Basic features until renewed" : ""}`}
        actions={canAsk ? <UpgradeRequestButton plans={biggerPlans} modules={missingModules} /> : null}
      />

      {lockedModule ? (
        <div role="status" className="tone-blue flex items-start gap-3 rounded-lg border bg-tone/5 p-4 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-tone" aria-hidden />
          <div>
            <p className="font-medium">{lockedModule.label} isn&apos;t included in your school&apos;s plan.</p>
            <p className="mt-0.5 text-muted-foreground">
              It comes with the {PLAN_LABELS[lockedModule.plan]} plan.{" "}
              {canAsk ? "Ask platform support to upgrade, or to add just this module." : "Ask your school admin about upgrading."}
            </p>
            {canAsk ? (
              <div className="mt-3">
                <UpgradeRequestButton plans={biggerPlans} modules={missingModules} defaultTarget={lockedModule.key} label={`Ask for ${lockedModule.label}`} />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {SCHOOL_PLANS.map((plan) => {
          const current = plan === school.plan;
          return (
            <section key={plan} className={cn("surface p-4", current && "ring-2 ring-primary")}>
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-semibold">{PLAN_LABELS[plan]}</h2>
                {current ? <span className="text-xs font-medium text-primary">Your plan</span> : null}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{PLAN_DESCRIPTIONS[plan]}</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {PLAN_MODULES.filter((m) => m.plan === plan).map((m) => (
                  <li key={m.key} className={cn("flex items-center gap-2", !isOn(m) && "text-muted-foreground")}>
                    {isOn(m) ? <Check className="size-3.5 shrink-0 text-primary" aria-hidden /> : <Lock className="size-3.5 shrink-0" aria-hidden />}
                    {m.label}
                    <span className="sr-only">{isOn(m) ? "(included)" : "(not included)"}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {canAsk ? (
        <section id="usage" aria-labelledby="usage-heading" className="scroll-mt-24 pt-4">
          <h2 id="usage-heading" className="text-heading">
            How full your plan is
          </h2>
          <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">
            Adding more than a limit is blocked. Ask for a bigger plan or a higher limit before you get there.
          </p>
          <dl className="mt-4 grid grid-cols-1 gap-y-5 border-y py-5 sm:grid-cols-3 sm:gap-y-0 sm:divide-x sm:divide-border">
            {usage.map((u) => {
              const pct = u.limit ? Math.min(100, Math.round((u.used / u.limit) * 100)) : null;
              const tight = pct !== null && pct >= 90;
              return (
                <div key={u.label} className="min-w-0 sm:px-6 sm:first:pl-0 sm:last:pr-0">
                  <dt className="text-[0.8125rem] text-muted-foreground">{u.label}</dt>
                  <dd className="mt-1.5 flex items-baseline gap-1.5">
                    <span className="text-metric text-[1.625rem] text-foreground">{u.used.toLocaleString("en-IN")}</span>
                    <span className="text-sm text-muted-foreground tabular-nums">{u.limit ? `of ${u.limit.toLocaleString("en-IN")}` : "· no limit"}</span>
                  </dd>
                  {pct !== null ? (
                    <dd className="mt-2.5">
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className={cn("animate-grow-x h-full rounded-full", tight ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} />
                      </div>
                      <p className={cn("mt-1.5 text-xs tabular-nums", tight ? "text-destructive" : "text-subtle-foreground")}>
                        {pct >= 100 ? "Full" : `${pct}% used`}
                      </p>
                    </dd>
                  ) : (
                    <dd className="mt-2.5 text-xs text-subtle-foreground">Your plan doesn&apos;t cap this.</dd>
                  )}
                </div>
              );
            })}
          </dl>
        </section>
      ) : null}

      {canAsk ? (
        <section aria-labelledby="invoices-heading" className="pt-4">
          <h2 id="invoices-heading" className="text-heading flex items-baseline gap-2">
            Invoices
            {invoices.length ? <span className="text-[0.8125rem] font-medium text-subtle-foreground tabular-nums">{invoices.length}</span> : null}
          </h2>
          <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">From the Skool OS team. Amounts include GST where it applies.</p>
          {invoices.length === 0 ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-dashed px-5 py-5 text-sm text-muted-foreground">
              <FileText className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
              No invoices yet. When the Skool OS team bills your school, each invoice appears here to download.
            </div>
          ) : (
            <ul className="surface mt-4 divide-y divide-border overflow-hidden text-sm">
              {invoices.map((inv) => {
                const overdue = inv.status === "UNPAID" && inv.dueDate < today;
                const state = inv.status === "PAID" ? "paid" : overdue ? "overdue" : "due";
                return (
                  <li key={inv.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-5 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{inv.number}</span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
                            state === "paid" ? "tone-emerald" : state === "overdue" ? "tone-rose" : "tone-amber",
                            "border-tone/30 bg-tone/10 text-tone"
                          )}
                        >
                          <span aria-hidden className="size-1.5 rounded-full bg-current" />
                          {state === "paid" ? "Paid" : state === "overdue" ? "Overdue" : "Due"}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                        {PLAN_LABELS[inv.plan]} plan · {format(inv.periodStart, "d MMM yyyy")} – {format(inv.periodEnd, "d MMM yyyy")} ·{" "}
                        {state === "paid"
                          ? `paid ${inv.paidAt ? format(inv.paidAt, "d MMM yyyy") : ""}`
                          : `${overdue ? "was due" : "due"} ${format(inv.dueDate, "d MMM yyyy")}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:justify-end">
                      <span className="text-base font-semibold tabular-nums">{formatInr(invoiceTotal(inv))}</span>
                      {inv.status === "UNPAID" && payOnline ? <PayInvoiceButton invoiceId={inv.id} number={inv.number} total={formatInr(invoiceTotal(inv))} /> : null}
                      <Button asChild size="sm" variant="outline">
                        <a href={`/api/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer" aria-label={`Download invoice ${inv.number} as PDF`}>
                          <FileText /> PDF
                        </a>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {hasUnpaid && (payOnline || payDetails.length) ? (
            <div className="mt-4 grid gap-4 rounded-2xl border px-5 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <h3 className="font-medium">How to pay</h3>
                <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">
                  {payOnline ? "Pay online by UPI, card or net banking with the Pay button; the invoice is marked paid at once. " : ""}
                  {payDetails.length
                    ? `${payOnline ? "Or transfer" : "Transfer"} to the account below, quoting the invoice number. It's marked paid once the Skool OS team sees it arrive.`
                    : ""}
                  {gateway?.testMode && payOnline ? <span className="ml-1 font-medium text-amber">Test mode: no real money moves.</span> : null}
                </p>
              </div>
              {payDetails.length ? (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[0.8125rem]">
                  {payDetails.map((d) => (
                    <div key={d.label} className="contents">
                      <dt className="text-muted-foreground">{d.label}</dt>
                      <dd className="font-medium break-all tabular-nums select-all">{d.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
