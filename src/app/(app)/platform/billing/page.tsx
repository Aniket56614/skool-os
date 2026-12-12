import { addDays, format } from "date-fns";
import { Download } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { PLAN_LABELS, SCHOOL_PLANS, daysUntilPlanExpiry, isPlanLapsed } from "@/lib/plans";
import { formatInr, getPriceList, isPaying, monthlyValue } from "@/lib/billing";
import type { BriefItem } from "@/components/dashboard/dashboard-hero";
import { FlatStats, Heading, PlatformHero } from "@/components/platform/page-hero";
import { PriceListForm } from "@/components/platform/price-list-form";
import { BillingSettingsForm } from "@/components/platform/billing-settings-form";
import { getPlatformSettings } from "@/lib/platform-settings";
import { PlanPaymentSettings } from "@/components/platform/plan-payment-settings";
import { appUrl } from "@/lib/app-url";
import { invoiceTotal } from "@/lib/invoice-tax";
import { MetaPill, Meter, PlatformSection, Row, RowList, compactInr } from "@/components/platform/platform-ui";

function daysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000);
}

export default async function PlatformBillingPage() {
  await requirePermission("platform.billing");
  const today = new Date();

  const [prices, schools, unpaid, collected, recentInvoices, settings, gateway] = await Promise.all([
    getPriceList(),
    prisma.school.findMany({
      select: { id: true, name: true, isActive: true, plan: true, planIsTrial: true, planExpiresAt: true, billingCycle: true, customPrice: true },
    }),
    prisma.invoice.findMany({ where: { status: "UNPAID" }, orderBy: { dueDate: "asc" }, include: { school: { select: { name: true } } } }),
    prisma.invoice.aggregate({ where: { status: "PAID", paidAt: { gte: daysAgo(30) } }, _sum: { amount: true } }),
    prisma.invoice.groupBy({ by: ["schoolId"], where: { createdAt: { gte: daysAgo(45) } }, _count: { _all: true } }),
    getPlatformSettings(),
    prisma.platformPaymentGateway.findUnique({ where: { id: "default" }, select: { keyId: true, enabled: true, webhookSecretEnc: true } }),
  ]);

  const paying = schools.filter((s) => isPaying(s, today));
  const mrr = paying.reduce((sum, s) => sum + monthlyValue(s, prices), 0);
  const mrrByPlan = Object.fromEntries(SCHOOL_PLANS.map((p) => [p, paying.filter((s) => s.plan === p).reduce((sum, s) => sum + monthlyValue(s, prices), 0)]));
  const overdue = unpaid.filter((i) => i.dueDate < today);
  // What schools owe, GST included.
  const overdueTotal = overdue.reduce((sum, i) => sum + invoiceTotal(i), 0);
  const trials = schools.filter((s) => s.isActive && s.planIsTrial && !isPlanLapsed(s, today)).length;

  // At risk: active schools whose plan has lapsed, or ends within 30 days with no invoice raised recently.
  const invoicedRecently = new Set(recentInvoices.map((r) => r.schoolId));
  const atRisk = schools
    .filter((s) => s.isActive && s.planExpiresAt && s.planExpiresAt <= addDays(today, 30) && (isPlanLapsed(s, today) || !invoicedRecently.has(s.id)))
    .sort((a, b) => a.planExpiresAt!.getTime() - b.planExpiresAt!.getTime());

  const chips: BriefItem[] = [
    ...(overdue.length
      ? [{ value: String(overdue.length), label: overdue.length === 1 ? "invoice overdue" : "invoices overdue", href: "#unpaid", tone: "rose" as const }]
      : []),
    ...(atRisk.length
      ? [
          {
            value: String(atRisk.length),
            label: atRisk.length === 1 ? "school at risk of leaving" : "schools at risk of leaving",
            href: "#at-risk",
            tone: "amber" as const,
          },
        ]
      : []),
    ...(unpaid.length - overdue.length
      ? [{ value: String(unpaid.length - overdue.length), label: "awaiting payment", href: "#unpaid", tone: "blue" as const }]
      : []),
  ];

  return (
    <div>
      <PlatformHero
        title={paying.length ? `${compactInr(mrr)} a month from ${paying.length} school${paying.length === 1 ? "" : "s"}.` : "No paying schools yet."}
        description={`Revenue, prices and invoices. ${gateway?.enabled ? "Online payments mark invoices paid on their own; others" : "Payments"} are recorded by hand. Revenue figures are before GST.`}
        chips={chips}
        emptyChip="Nothing to chase"
        actions={
          <Button asChild size="sm" variant="ghost">
            <a href="/api/platform/invoices/csv" download>
              <Download /> Export invoices
            </a>
          </Button>
        }
      />

      <FlatStats
        label="Revenue summary"
        stats={[
          { label: "Monthly revenue", value: compactInr(mrr), note: `${paying.length} paying school${paying.length === 1 ? "" : "s"}` },
          { label: "Annual run rate", value: compactInr(mrr * 12), note: `${trials} on trial` },
          { label: "Collected, 30 days", value: compactInr(Number(collected._sum.amount ?? 0)), note: "marked paid" },
          {
            label: "Overdue",
            value: compactInr(overdueTotal),
            note: `${overdue.length} invoice${overdue.length === 1 ? "" : "s"}, incl. GST`,
            tone: overdue.length ? "rose" : "emerald",
          },
        ]}
      />

      <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-10 lg:grid-cols-2">
        <section>
          <Heading description="Monthly value of paying schools (yearly prices divided by 12).">Revenue by plan</Heading>
          <ul className="space-y-4">
            {SCHOOL_PLANS.map((p) => (
              <li key={p}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                  <span>
                    <span className="font-medium">{PLAN_LABELS[p]}</span>
                    <span className="text-muted-foreground"> · {paying.filter((s) => s.plan === p).length} schools</span>
                  </span>
                  <span className="font-medium tabular-nums">{formatInr(mrrByPlan[p])}</span>
                </div>
                <Meter value={mrrByPlan[p]} max={mrr} danger={101} className="mt-2" />
              </li>
            ))}
          </ul>
        </section>

        <section id="at-risk" className="scroll-mt-24">
          <Heading count={atRisk.length || undefined} description="Plan lapsed, or ending within 30 days with no invoice raised.">
            At risk of leaving
          </Heading>
          {atRisk.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to chase right now.</p>
          ) : (
            <RowList className="surface overflow-hidden">
              {atRisk.map((s) => {
                const days = daysUntilPlanExpiry(s)!;
                return (
                  <Row
                    key={s.id}
                    href={`/platform/schools/${s.id}?tab=plan`}
                    title={s.name}
                    meta={PLAN_LABELS[s.plan]}
                    aside={
                      <MetaPill tone={days <= 0 ? "danger" : undefined}>
                        {days <= 0 ? `Lapsed ${format(s.planExpiresAt!, "d MMM")}` : `Ends in ${days} days`}
                      </MetaPill>
                    }
                  />
                );
              })}
            </RowList>
          )}
        </section>
      </div>

      <section id="unpaid" className="mt-10 scroll-mt-24">
        <Heading count={unpaid.length || undefined}>Unpaid invoices</Heading>
        {unpaid.length === 0 ? (
          <p className="text-sm text-muted-foreground">All invoices are paid.</p>
        ) : (
          <RowList className="surface overflow-hidden">
            {unpaid.map((inv) => {
              const late = inv.dueDate < today;
              return (
                <Row
                  key={inv.id}
                  href={`/platform/schools/${inv.schoolId}?tab=plan`}
                  title={inv.school.name}
                  meta={`${inv.number} · ${formatInr(invoiceTotal(inv))}${Number(inv.gstRate) > 0 ? " incl. GST" : ""}${inv.autoCreated ? " · raised automatically" : ""}${inv.remindersSent.length ? ` · ${inv.remindersSent.length} reminder${inv.remindersSent.length === 1 ? "" : "s"} sent` : ""}`}
                  aside={
                    <MetaPill tone={late ? "danger" : "muted"}>
                      {late ? "Overdue since" : "Due"} {format(inv.dueDate, "d MMM yyyy")}
                    </MetaPill>
                  }
                />
              );
            })}
          </RowList>
        )}
      </section>

      <div className="mt-12 space-y-5 sm:space-y-6">
        <PlatformSection title="Price list" description="List prices for new invoices, before GST. A school can have its own negotiated price on its page.">
          <PriceListForm prices={prices} />
        </PlatformSection>
        <div id="invoice-settings" className="scroll-mt-24">
          <PlatformSection title="Invoice settings" description="Printed on every invoice PDF, plus the GST rate, automatic invoicing and your bank and UPI details.">
            <BillingSettingsForm
              initial={{
                businessName: settings.businessName,
                businessAddress: settings.businessAddress,
                businessGstin: settings.businessGstin ?? "",
                businessState: settings.businessState ?? "",
                gstRate: settings.gstRate,
                autoInvoice: settings.autoInvoice,
                autoInvoiceDaysBefore: settings.autoInvoiceDaysBefore,
                bankAccountName: settings.bankAccountName ?? "",
                bankName: settings.bankName ?? "",
                bankAccountNumber: settings.bankAccountNumber ?? "",
                bankIfsc: settings.bankIfsc ?? "",
                upiId: settings.upiId ?? "",
              }}
            />
          </PlatformSection>
        </div>
        <div id="online-payments" className="scroll-mt-24">
          <PlatformSection title="Online invoice payments" description="The Skool OS Razorpay account schools pay plan invoices into. School fees never touch it: they go to each school's own account.">
            <PlanPaymentSettings
              gateway={gateway ? { keyId: gateway.keyId, testMode: gateway.keyId.startsWith("rzp_test_"), enabled: gateway.enabled, webhookSet: !!gateway.webhookSecretEnc } : null}
              webhookUrl={`${appUrl()}/api/billing/razorpay`}
            />
          </PlatformSection>
        </div>
      </div>
    </div>
  );
}
