"use client";

import { WorkflowArt } from "@/components/landing/workflow-art";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

// Illustrative workflows; switching roles never queries a protected route.
const ROLES = [
  {
    key: "leaders",
    label: "School leaders",
    title: "Trends, without asking for a report",
    body: "School Insights shows attendance over the month, class strength and the students who are slipping, by name. Part of the Advanced plan.",
    art: "insights",
    detail: "Attendance · Insights · Alerts",
  },
  {
    key: "teachers",
    label: "Teachers",
    title: "The register, marked from a phone",
    body: "Everyone starts present. The teacher taps the exceptions, saves, and the office sees the class as done.",
    art: "attendance",
    detail: "Attendance · Homework · Timetable",
  },
  {
    key: "finance",
    label: "Finance team",
    title: "Fees, installments and receipts",
    body: "Each student has a ledger of term installments, concessions and late fees. Record a payment and the receipt is ready to print.",
    art: "finance",
    detail: "Ledgers · Collections · Receipts",
  },
  {
    key: "transport",
    label: "Transport team",
    title: "Buses out, documents in date",
    body: "Routes, seats, vehicle checks and expiring licences and insurance on one screen. Parents follow the bus on their phone.",
    art: "transport",
    detail: "Routes / Vehicles / Documents",
  },
  {
    key: "parents",
    label: "Parents",
    title: "School updates, closer to home",
    body: "Fees due, homework, notices and results on a phone, built to stay quick on budget Android phones and slow data.",
    art: "family",
    detail: "Homework · Notices · Fees",
  },
] as const;

export function RolePreview() {
  return (
    <section id="roles" className="lp-roles scroll-mt-24 border-t bg-surface">
      <div className="lp-container py-20 lg:py-28">
        <p className="lp-eyebrow">04 / Every role. Its own rhythm.</p>
        <h2 className="lp-section-title mt-6 max-w-4xl">
          Different perspectives.
          <br />
          <span className="text-muted-foreground">One shared picture.</span>
        </h2>
        <Tabs defaultValue="leaders" className="mt-10 gap-8">
          <TabsList
            aria-label="Explore a product role"
            className="w-full justify-start gap-1 rounded-none border-y bg-transparent py-3 sm:w-fit"
          >
            {ROLES.map((role) => (
              <TabsTrigger
                key={role.key}
                value={role.key}
                className="min-h-11 rounded-md px-5"
              >
                {role.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {ROLES.map((role) => (
            <TabsContent
              key={role.key}
              value={role.key}
              className="outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <div className="grid items-center gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
                <div>
                  <p className="text-xs font-medium tracking-wider text-editorial uppercase">
                    {role.label}
                  </p>
                  <h3 className="mt-4 max-w-md font-heading text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">
                    {role.title}
                  </h3>
                  <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">
                    {role.body}
                  </p>
                  <p className="mt-7 border-y py-4 text-sm text-muted-foreground">
                    {role.detail}
                  </p>
                  <Link
                    href="/request-trial?type=demo"
                    className="mt-7 inline-flex min-h-11 items-center gap-2 text-sm font-medium"
                  >
                    Book a demo <ArrowUpRight aria-hidden className="size-4" />
                  </Link>
                </div>
                <figure className="lp-role-figure">
                  <WorkflowArt kind={role.art} />
                  <figcaption className="mt-4 text-xs text-muted-foreground">One shared system. A view for every role.</figcaption>
                </figure>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </section>
  );
}
