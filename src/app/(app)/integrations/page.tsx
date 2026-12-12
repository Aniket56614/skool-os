import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/app-url";
import { DEFAULT_MESSAGE_EVENTS } from "@/lib/messaging/events";
import { loadSender, messagingStatus } from "@/lib/messaging/provider";
import { istDayStart } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shared/page-header";
import { LinkTabs } from "@/components/shared/link-tabs";
import { EmptyState } from "@/components/shared/empty-state";
import { MessagingSettings } from "@/components/integrations/messaging-settings";
import { PaymentSettings } from "@/components/integrations/payment-settings";
import { EmailAccountSettings, TwilioAccountSettings } from "@/components/integrations/sender-accounts";
import { CheckCheck, ChevronDown, MessageCircle, Plug } from "lucide-react";

type Tab = "messages" | "email" | "payments" | "log";

export default async function IntegrationsPage({ searchParams }: PageProps<"/integrations">) {
  const session = await requirePermission("school.manage");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;
  const sp = await searchParams;
  const tab: Tab = sp.tab === "payments" ? "payments" : sp.tab === "email" ? "email" : sp.tab === "log" ? "log" : "messages";
  const outside = { channel: { in: ["WHATSAPP" as const, "SMS" as const] }, notification: { schoolId } };

  const [school, todayCounts, gateway, mailbox] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
    prisma.notificationDelivery.groupBy({ by: ["status"], where: { ...outside, createdAt: { gte: istDayStart() } }, _count: { _all: true } }),
    prisma.paymentGateway.findUnique({ where: { schoolId }, select: { keyId: true, enabled: true, allowPartPayment: true, webhookSecretEnc: true } }),
    prisma.schoolEmailAccount.findUnique({ where: { schoolId }, select: { host: true, port: true, secure: true, username: true, fromEmail: true, fromName: true } }),
  ]);
  const today = (s: string) => todayCounts.find((c) => c.status === s)?._count._all ?? 0;

  return (
    <div>
      <PageHeader icon={Plug} title="Messaging & payments" description="Send school updates to parents' phones and inboxes from the school's own accounts, and let them pay fees online.">
        <LinkTabs
          label="Section"
          value={tab}
          options={[
            { value: "messages", label: "WhatsApp & SMS", href: "/integrations" },
            { value: "email", label: mailbox ? "Email" : "Email (Skool OS)", href: "/integrations?tab=email" },
            { value: "payments", label: gateway?.enabled ? "Online payment" : "Online payment (off)", href: "/integrations?tab=payments" },
            { value: "log", label: today("SENT") ? `Sent today (${today("SENT")})` : "Sent messages", href: "/integrations?tab=log" },
          ]}
        />
      </PageHeader>

      {tab === "messages" ? (
        <MessagesTab schoolId={schoolId} schoolName={school?.name ?? "Your school"} today={{ sent: today("SENT"), failed: today("FAILED") }} />
      ) : tab === "email" ? (
        <EmailAccountSettings account={mailbox} schoolName={school?.name ?? "Your school"} />
      ) : tab === "payments" ? (
        <PaymentsTab schoolId={schoolId} gateway={gateway} />
      ) : (
        <LogTab schoolId={schoolId} failedOnly={sp.show === "failed"} />
      )}
    </div>
  );
}

const monthStart = () => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));

async function MessagesTab({ schoolId, schoolName, today }: { schoolId: string; schoolName: string; today: { sent: number; failed: number } }) {
  const [settings, monthSent, sender, twilio] = await Promise.all([
    prisma.schoolMessaging.findUnique({ where: { schoolId } }),
    prisma.notificationDelivery.count({ where: { channel: { in: ["WHATSAPP", "SMS"] }, status: "SENT", createdAt: { gte: monthStart() }, notification: { schoolId } } }),
    loadSender(schoolId),
    prisma.schoolTwilioAccount.findUnique({ where: { schoolId }, select: { accountSid: true, whatsappFrom: true, smsFrom: true, whatsappContentSid: true } }),
  ]);
  return (
    <MessagingSettings
      schoolName={schoolName}
      status={messagingStatus(sender)}
      settings={{ whatsappEnabled: settings?.whatsappEnabled ?? false, smsEnabled: settings?.smsEnabled ?? false, events: settings?.events ?? [...DEFAULT_MESSAGE_EVENTS], dailyLimit: settings?.dailyLimit ?? 1000 }}
      today={today}
      monthSent={monthSent}
      sendingAccount={<TwilioAccountSettings account={twilio} />}
    />
  );
}

async function PaymentsTab({ schoolId, gateway }: { schoolId: string; gateway: { keyId: string; enabled: boolean; allowPartPayment: boolean; webhookSecretEnc: string | null } | null }) {
  let webhookUrl: string | null = null;
  try {
    webhookUrl = `${appUrl()}/api/payments/razorpay/${schoolId}`;
  } catch {
    webhookUrl = null;
  }
  const orders = gateway ? await prisma.paymentOrder.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, take: 25, include: { student: { select: { firstName: true, lastName: true } } } }) : [];
  const since = monthStart();
  const paid = orders.filter((o) => o.createdAt >= since && o.status === "PAID");
  const paidTotal = paid.reduce((n, o) => n + Number(o.amount), 0);

  return (
    <div className="space-y-5">
      <PaymentSettings
        gateway={gateway ? { keyId: gateway.keyId, testMode: gateway.keyId.startsWith("rzp_test_"), enabled: gateway.enabled, allowPartPayment: gateway.allowPartPayment, webhookSet: !!gateway.webhookSecretEnc } : null}
        webhookUrl={webhookUrl}
      />
      {gateway ? (
        <section aria-labelledby="recent-title" className="surface">
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 sm:px-5">
            <h2 id="recent-title" className="text-heading">
              Online payments
            </h2>
            <p className="text-sm text-muted-foreground">
              This month <span className="text-metric text-foreground">₹{Math.round(paidTotal).toLocaleString("en-IN")}</span> from {paid.length} payment{paid.length === 1 ? "" : "s"}
            </p>
          </div>
          {orders.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">No online payments yet. They&apos;ll show here as parents pay.</p>
          ) : (
            <ul className="mt-3 divide-y border-t">
              {orders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                  <span className="min-w-0">
                    <span className="block text-sm text-foreground">
                      {o.student.firstName} {o.student.lastName}
                    </span>
                    <span className="block text-xs text-subtle-foreground">
                      {formatDistanceToNow(o.createdAt, { addSuffix: true })}
                      {o.status === "FAILED" && o.failureReason ? `, ${o.failureReason.toLowerCase()}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className={cn("text-sm tabular-nums", o.status === "PAID" ? "text-foreground" : "text-subtle-foreground line-through decoration-1")}>₹{Number(o.amount).toLocaleString("en-IN")}</span>
                    <span className={cn("w-16 text-right text-xs", o.status === "PAID" ? "text-emerald" : o.status === "FAILED" ? "text-subtle-foreground" : "text-amber")}>
                      {o.status === "PAID" ? "Paid" : o.status === "FAILED" ? "Not paid" : "Started"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

/** One row per message (not per recipient): "PTM reminder, 48 sent", opening to who got it. */
async function LogTab({ schoolId, failedOnly }: { schoolId: string; failedOnly: boolean }) {
  const notifications = await prisma.notification.findMany({
    where: { schoolId, deliveries: { some: { channel: { in: ["WHATSAPP", "SMS"] }, ...(failedOnly ? { status: "FAILED" } : {}) } } },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { deliveries: { where: { channel: { in: ["WHATSAPP", "SMS"] } }, orderBy: { createdAt: "asc" } } },
  });
  const deliveries = notifications.flatMap((n) => n.deliveries);
  const [users, guardians] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: [...new Set(deliveries.flatMap((d) => (d.userId ? [d.userId] : [])))] } },
      select: { id: true, email: true, guardian: { select: { firstName: true, lastName: true } }, staff: { select: { firstName: true, lastName: true } } },
    }),
    prisma.guardian.findMany({ where: { id: { in: [...new Set(deliveries.flatMap((d) => (d.guardianId ? [d.guardianId] : [])))] } }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const userOf = new Map(users.map((u) => [u.id, u]));
  const guardianOf = new Map(guardians.map((g) => [g.id, g]));
  const nameOf = (d: (typeof deliveries)[number]) => {
    const u = d.userId ? userOf.get(d.userId) : undefined;
    const p = u?.guardian ?? u?.staff ?? (d.guardianId ? guardianOf.get(d.guardianId) : undefined);
    return p ? `${p.firstName} ${p.lastName}` : (u?.email ?? "Unknown");
  };
  const masked = (phone: string | null) => (phone ? `${phone.slice(0, 5)}•••${phone.slice(-3)}` : null);

  return (
    <section aria-labelledby="log-title" className="surface">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-5">
        <h2 id="log-title" className="text-heading">
          {failedOnly ? "Messages that failed" : "Sent messages"}
        </h2>
        <Link href={failedOnly ? "/integrations?tab=log" : "/integrations?tab=log&show=failed"} className="text-sm text-primary hover:underline">
          {failedOnly ? "Show all" : "Show failed only"}
        </Link>
      </div>
      {notifications.length === 0 ? (
        <EmptyState
          bordered={false}
          icon={failedOnly ? CheckCheck : MessageCircle}
          title={failedOnly ? "Nothing failed" : "Nothing sent yet"}
          description={failedOnly ? "Every recent message reached its number." : "Turn on WhatsApp or SMS and choose what to send. Messages appear here as they go out."}
        />
      ) : (
        <ul className="mt-3 divide-y border-t">
          {notifications.map((n) => {
            const sent = n.deliveries.filter((d) => d.status === "SENT").length;
            const failed = n.deliveries.filter((d) => d.status === "FAILED").length;
            const waiting = n.deliveries.filter((d) => d.status === "PENDING").length;
            const shown = failedOnly ? n.deliveries.filter((d) => d.status === "FAILED") : n.deliveries;
            return (
              <li key={n.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-accent/30 sm:px-5 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-foreground">{n.title}</span>
                      <span className="block text-xs text-subtle-foreground">{formatDistanceToNow(n.createdAt, { addSuffix: true })}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
                      <span className="text-emerald">{sent} sent</span>
                      {failed ? <span className="text-rose">{failed} failed</span> : null}
                      {waiting ? <span className="text-amber">{waiting} sending</span> : null}
                      <ChevronDown className="size-4 text-subtle-foreground transition-transform group-open:rotate-180" aria-hidden />
                    </span>
                  </summary>
                  <div className="border-t bg-muted/20 px-4 py-3 sm:px-5">
                    <p className="mb-2 max-w-prose text-xs whitespace-pre-line text-muted-foreground">{n.body}</p>
                    <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                      {shown.map((d) => (
                        <li key={d.id} className="flex items-baseline justify-between gap-3 text-xs">
                          <span className="min-w-0">
                            <span className="text-foreground">{nameOf(d)}</span>
                            <span className="text-subtle-foreground">
                              {" "}
                              {d.channel === "WHATSAPP" ? "WhatsApp" : "SMS"}
                              {masked(d.toPhone) ? `, ${masked(d.toPhone)}` : ""}
                              {d.userId ? "" : ", no app login"}
                            </span>
                            {d.error ? <span className="block text-rose">{d.error}</span> : null}
                          </span>
                          <span className={cn("shrink-0", d.status === "SENT" ? "text-emerald" : d.status === "FAILED" ? "text-rose" : "text-subtle-foreground")}>
                            {d.status === "SENT" ? "Sent" : d.status === "FAILED" ? "Failed" : d.status === "SKIPPED" ? "Skipped" : "Sending"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
