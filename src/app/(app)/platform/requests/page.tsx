import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Inbox } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { Heading, PlatformHero, QuietEmpty } from "@/components/platform/page-hero";
import { MetaPill, ROW_FX, Row, RowList } from "@/components/platform/platform-ui";
import { TrialRequestActions } from "@/components/platform/trial-request-actions";
import { CopyLinkButton } from "@/components/platform/copy-link-button";
import { cn } from "@/lib/utils";

export default async function TrialRequestsPage() {
  await requirePermission("platform.editSchools");
  const [pending, decided] = await Promise.all([
    prisma.trialRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } }),
    prisma.trialRequest.findMany({
      where: { status: { not: "PENDING" } },
      orderBy: { decidedAt: "desc" },
      take: 30,
      include: { school: { select: { id: true, name: true } } },
    }),
  ]);

  return (
    <div>
      <PlatformHero
        title={pending.length ? `${pending.length} school${pending.length === 1 ? " wants" : "s want"} to try Skool OS.` : "No requests waiting."}
        description={
          <>
            Schools ask from the public{" "}
            <Link href="/request-trial" className="text-foreground underline underline-offset-4 hover:text-primary">
              trial form
            </Link>
            . Approving one sets the school up on a trial plan and emails its admin their sign-in.
          </>
        }
        actions={<CopyLinkButton path="/request-trial">Copy form link</CopyLinkButton>}
      />

      {pending.length === 0 ? (
        <QuietEmpty icon={<Inbox />} title="Share the form to get requests">
          Put the trial form link on your website or send it to schools you&apos;re talking to. Each request lands here with the school, contact and
          roughly how many students. You pick the plan and trial length when you approve it.
        </QuietEmpty>
      ) : (
        <section>
          <Heading count={pending.length} description="Oldest first.">
            Waiting for a decision
          </Heading>
          <ul className="surface divide-y divide-border overflow-hidden">
            {pending.map((r) => {
              const place = [r.city, r.state].filter(Boolean).join(", ");
              return (
                <li key={r.id} className={cn("flex flex-col gap-4 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between", ROW_FX)}>
                  <div className="min-w-0">
                    <p className="font-heading text-[0.9375rem] font-semibold wrap-anywhere">{r.schoolName}</p>
                    <p className="mt-0.5 text-[0.8125rem] text-muted-foreground wrap-anywhere">
                      {[place, r.studentCount ? `about ${r.studentCount.toLocaleString("en-IN")} students` : null, `asked ${formatDistanceToNow(r.createdAt, { addSuffix: true })}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="mt-2 text-sm wrap-anywhere">
                      {r.contactName}
                      <span className="text-muted-foreground">
                        {" "}
                        · <a href={`mailto:${r.email}`} className="hover:text-foreground hover:underline">{r.email}</a> ·{" "}
                        <a href={`tel:${r.phone}`} className="hover:text-foreground hover:underline">{r.phone}</a>
                      </span>
                    </p>
                    {r.message ? <p className="mt-2 max-w-prose border-l border-border-strong pl-3 text-sm whitespace-pre-line text-muted-foreground">{r.message}</p> : null}
                  </div>
                  <div className="shrink-0">
                    <TrialRequestActions id={r.id} schoolName={r.schoolName} contactName={r.contactName} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {decided.length > 0 ? (
        <section className="mt-10">
          <Heading count={decided.length}>Decided</Heading>
          <RowList className="surface overflow-hidden">
            {decided.map((r) => (
              <Row
                key={r.id}
                href={r.school ? `/platform/schools/${r.school.id}` : undefined}
                title={r.schoolName}
                meta={`${r.contactName} · by ${r.decidedByName ?? "—"}${r.decidedAt ? ` ${formatDistanceToNow(r.decidedAt, { addSuffix: true })}` : ""}${r.decisionNote ? ` · ${r.decisionNote}` : ""}`}
                aside={<MetaPill tone={r.status === "APPROVED" ? undefined : "muted"}>{r.status === "APPROVED" ? "Trial started" : "Rejected"}</MetaPill>}
              />
            ))}
          </RowList>
        </section>
      ) : null}
    </div>
  );
}
