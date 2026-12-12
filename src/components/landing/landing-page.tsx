import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUpRight,
  Mail,
  Phone as PhoneIcon,
  BookOpen,
  UsersRound,
  Receipt,
  Bus,
  MessageSquare,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { SkoolLogo } from "@/components/brand/skool-logo";
import { LandingHeader } from "@/components/landing/landing-header";
import { RolePreview } from "@/components/landing/role-preview";
import { SchoolDay } from "@/components/landing/school-day";
import { CampusScene } from "@/components/landing/campus-scene";
import { WorkflowArt } from "@/components/landing/workflow-art";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import "./landing.css";
import "./landing-motion.css";
import {
  SOCIAL_LABELS,
  SocialIcon,
  type SocialPlatform,
} from "@/components/landing/social-icon";
import {
  PLAN_DESCRIPTIONS,
  PLAN_LABELS,
  PLAN_LIMITS,
  PLAN_MODULES,
  SCHOOL_PLANS,
  planIncludes,
} from "@/lib/plans";

// Original artwork explains workflows; it is never presented as a live product capture.

/** Same request form, opened in demo mode; requests arrive marked as demos. */
const DEMO_HREF = "/request-trial?type=demo";

const btn = (
  variant: "default" | "outline" | "ghost",
  size: "sm" | "lg" | "default" = "default",
  extra?: string,
) => cn(buttonVariants({ variant, size }), extra);

export function LandingPage() {
  return (
    <div className="lp-end-scope flex min-h-dvh flex-col overflow-x-clip">
      <a href="#landing-content" className="lp-skip">
        Skip to content
      </a>
      <LandingHeader />
      <main
        id="landing-content"
        tabIndex={-1}
        className="min-w-0 flex-1 outline-none"
      >
        <Hero />
        <ProductReveal />
        <CoreMessage />
        <SchoolDay />
        <ContrastStatement />
        <CapabilityStories />
        <RolePreview />
        <Switch />
        <HowItWorks />
        <Pricing />
        <Fit />
        <SocialProof />
        <Faq />
        <Closing />
      </main>
      <Footer />
    </div>
  );
}

/* ---- Pieces ---------------------------------------------------------------- */

function H2({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        "font-heading text-[clamp(1.875rem,1.25rem+2vw,3rem)] leading-[1.05] font-semibold tracking-[-0.035em] text-balance",
        className,
      )}
    >
      {children}
    </h2>
  );
}

/* ---- Editorial hero and platform overview ------------------------------------ */

function Hero() {
  return (
    <section className="lp-hero">
      <div className="lp-container">
        <div className="lp-hero-heading">
          <p className="lp-hero-kicker"><span /> The operating system for modern schools</p>
          <h1 className="lp-headline"><span>School,</span> <span className="lp-headline-accent">in sync.</span><span className="lp-headline-spark" aria-hidden>&#10035;</span></h1>
          <p className="lp-hero-summary">A thousand moving parts. One beautifully connected school day.</p>
          <div className="lp-hero-actions">
            <Link href="/request-trial" className={btn("default", "lg", "lp-action lp-action-primary")}>Request a free trial <span><ArrowUpRight aria-hidden /></span></Link>
            <Link href={DEMO_HREF} className={btn("outline", "lg", "lp-action")}>Book a demo <ArrowUpRight aria-hidden /></Link>
          </div>
        </div>
        <CampusScene />
        <div className="lp-hero-footnote"><span>Made for India. Built around your school.</span><a href="#platform" className="lp-scroll-link">Meet your connected school <ArrowDown aria-hidden /></a></div>
      </div>
    </section>
  );
}

const CONNECTIONS = [
  { icon: BookOpen, name: "Teaching", detail: "Registers to report cards" },
  { icon: UsersRound, name: "Administration", detail: "People to permissions" },
  { icon: Receipt, name: "Finance", detail: "Installments to receipts" },
  { icon: Bus, name: "Transport", detail: "Routes to the school gate" },
  { icon: MessageSquare, name: "Families", detail: "Homework to home" },
];

function ProductReveal() {
  return (
    <section id="platform" className="lp-reveal">
      <div className="lp-container">
        <div className="lp-section-top"><p className="lp-eyebrow">01 / The whole school, connected</p><span className="lp-small-note">Less chasing. Better handoffs.</span></div>
        <div className="lp-platform-intro"><h2>Good days start<br />with better connections.</h2><p>Attendance, fees, academics, transport and family updates. Shared by the people who keep your school moving, on one set of records.</p></div>
        <ol className="lp-platform-flow">
          {CONNECTIONS.map(({ icon: Icon, name, detail }, i) => <li key={name}><span className="lp-platform-node"><Icon aria-hidden strokeWidth={1.3} /></span><span className="lp-platform-index">0{i + 1}</span><h3>{name}</h3><p>{detail}</p></li>)}
        </ol>
        <dl className="lp-product-facts">
          <div><dt>Connected modules</dt><dd>30+</dd></div>
          <div><dt>Role-specific views</dt><dd>13</dd></div>
          <div><dt>CSV import workflows</dt><dd>4</dd></div>
          <div><dt>To set up, usually</dt><dd>1 day</dd></div>
        </dl>
      </div>
    </section>
  );
}

function CoreMessage() {
  return (
    <section className="lp-core lp-chapter">
      <div className="lp-container">
        <p className="lp-eyebrow">One school. A thousand moving parts.</p>
        <h2 className="lp-statement">
          One place for
          <br />
          <span>everything.</span>
        </h2>
        <div className="lp-core-copy">
          <span aria-hidden className="lp-brand-line" />
          <p>
            Shared by the office, teachers, leadership and parents, on one set
            of records. So the everyday work of running a school finally comes
            together.
          </p>
        </div>
      </div>
    </section>
  );
}

function ContrastStatement() {
  return (
    <section className="brand-panel lp-contrast lp-chapter">
      <div className="lp-container">
        <div className="lp-section-top">
          <p className="lp-eyebrow">More room for what matters</p>
          <span className="lp-contrast-symbol" aria-hidden>
            &#8599;
          </span>
        </div>
        <h2 className="lp-statement">
          Less admin.
          <br />
          <span>More education.</span>
        </h2>
        <p className="lp-contrast-copy">
          Attendance marked once. Student-level ledgers. Notices in each
          family&apos;s own view. Fewer gaps between the people who keep your
          school moving.
        </p>
      </div>
    </section>
  );
}

function CapabilityStories() {
  return (
    <section className="lp-capabilities lp-chapter">
      <div className="lp-container">
        <div className="lp-section-top">
          <p className="lp-eyebrow">03 / The work, reimagined</p>
          <p className="lp-small-note">
            A whole school, thoughtfully connected.
          </p>
        </div>
        <article className="lp-case lp-case-wide">
          <div className="lp-case-heading">
            <span className="lp-case-number">01</span>
            <h2>
              Know what
              <br />
              needs you.
            </h2>
            <div>
              <p>
                One absent child shouldn&apos;t take four people to notice. The
                register is the record, and the alert scan flags patterns to the
                right staff. Smart alerts are part of the Advanced plan.
              </p>
              <Link href={DEMO_HREF} className="lp-detail-link">
                Explore school administration <ArrowUpRight aria-hidden />
              </Link>
            </div>
          </div>
          <figure className="lp-case-visual">
            <WorkflowArt kind="insights" />
            <figcaption>
              Attendance, fees and outstanding work / Smart alerts / Advanced
              plan
            </figcaption>
          </figure>
        </article>
        <article className="lp-case lp-case-finance">
          <div className="lp-case-copy">
            <span className="lp-case-number">02 / Finance</span>
            <h2>
              Every rupee.
              <br />
              Accounted for.
            </h2>
            <p>
              Student-level fee ledgers, term installments, concessions and late
              fees. Record a payment and the receipt is ready to print.
            </p>
            <Link href={DEMO_HREF} className="lp-detail-link">
              Explore fee workflows <ArrowUpRight aria-hidden />
            </Link>
          </div>
          <figure className="lp-case-visual">
            <WorkflowArt kind="finance" />
            <figcaption>
              Fee ledger / Installments, payments and receipts
            </figcaption>
          </figure>
        </article>
        <article className="lp-case lp-case-transport">
          <figure className="lp-case-visual">
            <WorkflowArt kind="transport" />
            <figcaption>
              Routes, seats, checks and expiring vehicle documents
            </figcaption>
          </figure>
          <div className="lp-case-copy">
            <span className="lp-case-number">
              03 / Transport & communication
            </span>
            <h2>
              From the gate.
              <br />
              To their home.
            </h2>
            <p>
              Manage routes and vehicle operations, while parents find homework,
              notices, fees and results in their own view.
            </p>
            <Link href={DEMO_HREF} className="lp-detail-link">
              Explore the connected school <ArrowUpRight aria-hidden />
            </Link>
          </div>
        </article>
        <div className="lp-academic-note">
          <p className="lp-eyebrow">And everything in between</p>
          <p>Timetables. Homework. Exams. Report cards.</p>
          <a href="#pricing" className="lp-detail-link">
            Compare module entitlements <ArrowUpRight aria-hidden />
          </a>
        </div>
      </div>
    </section>
  );
}

const SWITCH = [
  {
    before: "Attendance on paper, typed up later",
    after: "Marked once on a phone, visible to the office straight away",
  },
  {
    before: "Fee dues tracked in a spreadsheet",
    after:
      "Per-student ledgers with installments, late fees and printed receipts",
  },
  {
    before: "Parents updated through chat groups",
    after: "Notices, homework, fees and results in each family's own view",
  },
  {
    before: "Problems found when someone goes looking",
    after:
      "Alerts for absences, dues and pending work, sent to the right person",
  },
  {
    before: "A separate app for bus tracking",
    after: "Routes, drivers and live bus location in the same system",
  },
  {
    before: "Weeks of setup and staff training",
    after:
      "Set up within a working day, with screens built to need no training",
  },
];

function Switch() {
  return (
    <section
      id="switch"
      className="lp-comparison scroll-mt-24 border-t border-border/70"
    >
      <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:py-32">
        <div className="grid gap-6 lg:grid-cols-2">
          <H2>What changes when the whole school is on one system.</H2>
          <p className="self-end text-lg text-pretty text-muted-foreground">
            Most schools run on registers, spreadsheets, chat groups and a
            legacy ERP that only the office can use. Skool OS replaces the gaps
            between them.
          </p>
        </div>

        <div className="lp-comparison-table mt-12 border-t">
          <div className="hidden grid-cols-2 border-b bg-surface text-sm font-medium sm:grid">
            <p className="px-5 py-4 text-subtle-foreground sm:px-8">
              Without a shared system
            </p>
            <p className="border-l px-5 py-4 text-primary sm:px-8">
              With Skool OS
            </p>
          </div>
          <dl>
            {SWITCH.map((r) => (
              <div
                key={r.before}
                className="grid border-b last:border-b-0 sm:grid-cols-2"
              >
                <dt className="px-5 pt-5 text-sm text-pretty text-subtle-foreground sm:px-8 sm:py-5 sm:text-base sm:text-muted-foreground">
                  <span className="lp-strike">{r.before}</span>
                </dt>
                <dd className="px-5 pt-1.5 pb-5 text-pretty sm:border-l sm:px-8 sm:py-5">
                  {r.after}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/* ---- How it works -------------------------------------------------------------------- */

const STEPS = [
  {
    title: "Request a trial",
    body: "Tell us about your school in a short form.",
  },
  {
    title: "We set up your school",
    body: "Your school is created and your sign-in emailed, usually within a working day.",
  },
  {
    title: "Bring your records",
    body: "Import students, staff, attendance and fees from CSV instead of retyping them.",
  },
  {
    title: "Invite everyone",
    body: "Create logins for staff, parents and students. Each person sees their own screens.",
  },
];

function HowItWorks() {
  return (
    <section
      id="how"
      className="lp-onboarding scroll-mt-24 border-t border-border/70 bg-surface"
    >
      <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:py-32">
        <H2 className="max-w-2xl">
          From sign-up to the first register in days.
        </H2>
        <ol className="relative mt-16 grid gap-10 md:grid-cols-4 md:gap-8">
          {STEPS.map((st, i) => (
            <li key={st.title} className="relative flex gap-5 md:block">
              <span className="lp-step shrink-0 font-heading text-4xl font-normal text-primary tabular-nums">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="md:mt-6">
                <h3 className="font-heading text-lg font-semibold tracking-[-0.01em]">
                  {st.title}
                </h3>
                <p className="mt-2 text-pretty text-muted-foreground">
                  {st.body}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---- Pricing: real plans from src/lib/plans.ts, no amounts (quoted per school) ---------------- */

const formatLimit = (n: number | null, unit: string) =>
  n === null
    ? `Unlimited ${unit}`
    : `Up to ${n.toLocaleString("en-IN")} ${unit}`;
const formatStorage = (mb: number | null) =>
  mb === null
    ? "Unlimited storage"
    : `${Math.round(mb / 1024)} GB file storage`;

function Pricing() {
  return (
    <section
      id="pricing"
      className="lp-pricing scroll-mt-24 border-t border-border/70"
    >
      <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:py-32">
        <div className="grid gap-6 lg:grid-cols-2">
          <H2>Plans that grow with your school.</H2>
          <p className="self-end text-lg text-pretty text-muted-foreground">
            Every plan includes everything in the one before it, billed monthly
            or yearly. Pricing depends on your school&apos;s size, so we&apos;ll
            send you a quote.
          </p>
        </div>

        <div className="lp-pricing-grid mt-14 grid lg:grid-cols-3">
          {SCHOOL_PLANS.map((plan, i) => {
            const own = PLAN_MODULES.filter((m) => m.plan === plan);
            const limits = PLAN_LIMITS[plan];
            return (
              <article key={plan} className="lp-price-column">
                <div className="flex h-full flex-col">
                  <h3 className="font-heading text-2xl font-semibold tracking-[-0.02em]">
                    {PLAN_LABELS[plan]}
                  </h3>
                  <p className="mt-3 text-pretty text-muted-foreground">
                    {PLAN_DESCRIPTIONS[plan]}
                  </p>
                  <ul className="mt-6 space-y-1.5 border-y py-5 text-sm">
                    <li>{formatLimit(limits.students, "students")}</li>
                    <li>{formatLimit(limits.staff, "staff")}</li>
                    <li>{formatStorage(limits.storageMb)}</li>
                  </ul>
                  <p className="mt-5 text-sm text-subtle-foreground">
                    {i === 0
                      ? "Includes:"
                      : `Everything in ${PLAN_LABELS[SCHOOL_PLANS[i - 1]]}, plus:`}
                  </p>
                  <ul className="mt-3 flex-1 space-y-2 text-sm">
                    {own.map((m) => (
                      <li key={m.key} className="flex gap-2.5">
                        <span
                          aria-hidden
                          className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary"
                        />
                        {m.label}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/request-trial"
                    className={btn("outline", "lg", "mt-8 h-11 w-full")}
                  >
                    Ask for pricing
                  </Link>
                </div>
              </article>
            );
          })}
        </div>

        <details className="group mt-8 overflow-clip border-y">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 bg-surface px-5 py-4 font-medium sm:px-8 [&::-webkit-details-marker]:hidden">
            Compare every module
            <span
              aria-hidden
              className="text-2xl leading-none font-normal text-subtle-foreground transition-transform duration-200 group-open:rotate-45"
            >
              +
            </span>
          </summary>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-y bg-surface/50">
                  <th
                    scope="col"
                    className="px-5 py-3 font-medium text-subtle-foreground sm:px-8"
                  >
                    Module
                  </th>
                  {SCHOOL_PLANS.map((plan) => (
                    <th
                      key={plan}
                      scope="col"
                      className="w-28 px-3 py-3 text-center font-medium"
                    >
                      {PLAN_LABELS[plan]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PLAN_MODULES.map((m) => (
                  <tr key={m.key} className="border-b last:border-b-0">
                    <th scope="row" className="px-5 py-2.5 font-normal sm:px-8">
                      {m.label}
                    </th>
                    {SCHOOL_PLANS.map((plan) => (
                      <td key={plan} className="px-3 py-2.5 text-center">
                        {planIncludes(plan, m.plan) ? (
                          <span className="text-primary">
                            ✓<span className="sr-only">Included</span>
                          </span>
                        ) : (
                          <span className="text-subtle-foreground">
                            –<span className="sr-only">Not included</span>
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <p className="mt-4 text-sm text-subtle-foreground">
          Student, staff and storage limits can be raised for an individual
          school.
        </p>
      </div>
    </section>
  );
}

/* ---- Social proof: built but switched off ------------------------------------------------
   Renders nothing until real data is added. Only add schools that have agreed
   to be named, and quotes from real, named people. */

type Testimonial = {
  quote: string;
  name: string;
  role: string;
  school: string;
};
type SchoolLogo = { name: string; src: string };

const SCHOOL_LOGOS: SchoolLogo[] = [];
const TESTIMONIALS: Testimonial[] = [];

function SocialProof() {
  if (SCHOOL_LOGOS.length === 0 && TESTIMONIALS.length === 0) return null;
  return (
    <section
      aria-label="Schools using Skool OS"
      className="border-t border-border/70"
    >
      <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:py-32">
        {SCHOOL_LOGOS.length > 0 && (
          <ul className="flex flex-wrap items-center justify-center gap-x-12 gap-y-6 opacity-80">
            {SCHOOL_LOGOS.map((l) => (
              <li key={l.name}>
                <Image
                  src={l.src}
                  alt={l.name}
                  width={160}
                  height={48}
                  unoptimized
                  className="h-10 w-auto grayscale"
                />
              </li>
            ))}
          </ul>
        )}
        {TESTIMONIALS.length > 0 && (
          <div className="mt-16 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {TESTIMONIALS.map((t) => (
              <figure key={t.name} className="lp-notch">
                <div>
                  <blockquote className="text-pretty">
                    &ldquo;{t.quote}&rdquo;
                  </blockquote>
                  <figcaption className="mt-5 text-sm">
                    <span className="font-medium">{t.name}</span>
                    <span className="text-subtle-foreground">
                      , {t.role}, {t.school}
                    </span>
                  </figcaption>
                </div>
              </figure>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ---- Fit for Indian schools ---------------------------------------------------------- */

const FIT = [
  {
    title: "₹ and installments",
    body: "Fee plans in rupees with en-IN formatting, split by term, with concessions and late fees.",
  },
  {
    title: "Budget phones, slow data",
    body: "Teacher, parent and student screens stay light enough for low-end Android phones.",
  },
  {
    title: "Paper still matters",
    body: "Receipts, report cards and reports print cleanly, and stay legible in black and white.",
  },
  {
    title: "Your spreadsheets, imported",
    body: "Bring students, staff, attendance and fees across from CSV instead of retyping.",
  },
  {
    title: "Thirteen roles",
    body: "From accountant to driver, each person sees only the screens and data their job needs.",
  },
  {
    title: "Every change recorded",
    body: "The audit log keeps who created, changed or deleted what, and when. On the Advanced plan.",
  },
];

function Fit() {
  return (
    <section className="lp-local-fit border-t border-border/70 bg-surface">
      <div className="mx-auto grid max-w-7xl gap-14 px-4 py-24 sm:px-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-20 lg:py-32">
        <H2>Made for the way Indian schools already work.</H2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {FIT.map((f) => (
            <div key={f.title} className="lp-notch">
                <dt className="font-heading text-lg font-semibold tracking-[-0.01em]">
                  {f.title}
                </dt>
                <dd className="mt-2 text-pretty text-muted-foreground">
                  {f.body}
                </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ---- FAQ -------------------------------------------------------------------------- */

const FAQ_GROUPS = [
  {
    title: "Getting started",
    items: [
      {
        q: "How long does it take to get started?",
        a: "Request a trial with a few details about your school. We set it up and email your sign-in, usually within a working day. You can then import your records from CSV and create logins for staff, parents and students.",
      },
      {
        q: "Do teachers and parents need training?",
        a: "The screens are built for people with limited computer comfort: plain labels, an obvious next step, and forgiving errors. Teachers and parents mostly use it on their phones.",
      },
      {
        q: "Can we keep our existing records?",
        a: "Yes. Students, staff, attendance and fees can be imported from CSV files.",
      },
    ],
  },
  {
    title: "Plans & billing",
    items: [
      {
        q: "How is Skool OS priced and billed?",
        a: "Each school is on one of three plans, Basic, Standard or Advanced, billed monthly or yearly with an invoice for every payment. Pricing depends on your school's size, so ask us for a quote.",
      },
      {
        q: "Can parents pay fees online, and can we message them on WhatsApp?",
        a: "Yes. A school can connect online fee payment and send updates to parents' phones by WhatsApp and SMS, both from the Messaging & payments page.",
      },
      {
        q: "What happens if our plan lapses?",
        a: "The school falls back to the Basic plan's modules until the plan is renewed.",
      },
    ],
  },
  {
    title: "Data & support",
    items: [
      {
        q: "Who can see student data?",
        a: "Each school's data is kept separate, and each of the thirteen roles is limited to what that job needs. Every change is recorded in the audit log.",
      },
      {
        q: "What does the assistant see?",
        a: "It answers from your school's data, and only within what the person asking is allowed to see under their role.",
      },
      {
        q: "What support do we get?",
        a: "Staff can raise a support request from inside the app, under Help, and follow its progress there.",
      },
    ],
  },
];

function Faq() {
  return (
    <section id="faq" className="scroll-mt-16 border-t border-border/70">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-24 sm:px-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-20 lg:py-32">
        {/* Stays in view beside the questions, so the way to ask is always one glance away. */}
        <div className="lg:sticky lg:top-28 lg:self-start">
          <H2>Questions schools ask us.</H2>
          <p className="mt-5 text-lg text-pretty text-muted-foreground">
            What schools usually want to know before they switch. If yours
            isn&apos;t here, ask us directly.
          </p>
          <div className="lp-notch mt-10">
            <div>
              <p className="font-heading text-lg font-semibold tracking-[-0.01em]">
                Still have a question?
              </p>
              <p className="mt-2 text-sm text-pretty text-muted-foreground">
                Write or call us, or book a demo and we&apos;ll walk you through
                Skool OS with your own school in mind.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <Link
                  href={DEMO_HREF}
                  className={btn("default", "default", "mr-1 h-10 px-4")}
                >
                  Book a demo
                </Link>
                {CONTACT.email && (
                  <a
                    href={`mailto:${CONTACT.email}`}
                    aria-label={`Email us at ${CONTACT.email}`}
                    title={`Email us at ${CONTACT.email}`}
                    className={iconButton}
                  >
                    <Mail className="size-[1.125rem]" strokeWidth={1.75} />
                  </a>
                )}
                {CONTACT.phone && (
                  <a
                    href={`tel:${CONTACT.phone.replace(/\s/g, "")}`}
                    aria-label={`Call us on ${CONTACT.phone}`}
                    title={`Call us on ${CONTACT.phone}`}
                    className={iconButton}
                  >
                    <PhoneIcon className="size-[1.125rem]" strokeWidth={1.75} />
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-12">
          {FAQ_GROUPS.map((g) => (
            <div key={g.title}>
              <h3 className="text-sm font-medium text-primary">{g.title}</h3>
              <div className="mt-3 border-b">
                {g.items.map((f) => (
                  <details
                    key={f.q}
                    name="landing-faq"
                    className="group border-t py-5"
                  >
                    <summary className="flex cursor-pointer list-none items-baseline justify-between gap-6 font-heading text-lg font-semibold tracking-[-0.01em] transition-colors hover:text-primary [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span
                        aria-hidden
                        className="text-2xl leading-none font-normal text-subtle-foreground transition-transform duration-200 group-open:rotate-45"
                      >
                        +
                      </span>
                    </summary>
                    <p className="mt-3 max-w-2xl text-pretty text-muted-foreground">
                      {f.a}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---- Closing + footer ------------------------------------------------------------------- */

function Closing() {
  return (
    <section className="lp-closing">
      <div className="lp-container">
        <p className="lp-eyebrow">Your next chapter</p>
        <h2>
          A better school
          <br />
          starts <span>here.</span>
        </h2>
        <div className="lp-closing-bottom">
          <p>
            Bring your school&apos;s everyday work into one connected system.
          </p>
          <div className="lp-hero-actions">
            <Link
              href="/request-trial"
              className={btn("default", "lg", "lp-action")}
            >
              Request a free trial{" "}
              <ArrowUpRight aria-hidden className="size-4" />
            </Link>
            <Link
              href={DEMO_HREF}
              className={btn("outline", "lg", "lp-action")}
            >
              Book a demo
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* Fill these in to show them in the footer; empty entries are hidden. */
const CONTACT = {
  email: "ayushsinghrajput9801@gmail.com",
  phone: "+91 86030 96894",
  address: "",
  /* One entry per profile, e.g. { platform: "linkedin", href: "https://www.linkedin.com/company/..." }. */
  social: [] as { platform: SocialPlatform; href: string }[],
};

const LEGAL = [
  { label: "Terms of Use", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Sitemap", href: "/sitemap" },
];

const iconButton =
  "grid size-11 place-items-center rounded-lg border border-border-strong text-muted-foreground transition-colors hover:border-primary/60 hover:bg-primary/10 hover:text-primary";

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: { label: string; href: string }[];
}) {
  return (
    <nav aria-label={title}>
      <p className="text-sm font-medium text-foreground">{title}</p>
      <ul className="mt-5 space-y-3 text-sm text-muted-foreground">
        {links.map((l) => (
          <li key={l.label}>
            <a
              href={l.href}
              className="transition-colors hover:text-foreground"
            >
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Footer() {
  const contact = [
    CONTACT.email && {
      label: `Email us at ${CONTACT.email}`,
      href: `mailto:${CONTACT.email}`,
      icon: Mail,
    },
    CONTACT.phone && {
      label: `Call us on ${CONTACT.phone}`,
      href: `tel:${CONTACT.phone.replace(/\s/g, "")}`,
      icon: PhoneIcon,
    },
  ].filter(Boolean) as { label: string; href: string; icon: typeof Mail }[];

  return (
    <footer className="lp-footer border-t border-border/70 bg-surface">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-12 px-4 pt-16 pb-12 sm:px-6 md:grid-cols-3 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))] lg:pt-20">
        <div className="col-span-2 max-w-sm md:col-span-3 lg:col-span-1">
          <SkoolLogo className="text-lg" />
          <p className="mt-4 text-pretty text-muted-foreground">
            The operating system for modern schools. Attendance, fees, exams,
            transport and parents, in one place.
          </p>
          {/* Icon-only buttons; the address or platform shows as a tooltip and is read out by screen readers. */}
          <ul className="mt-6 flex flex-wrap gap-2.5">
            {contact.map((c) => (
              <li key={c.href}>
                <a
                  href={c.href}
                  aria-label={c.label}
                  title={c.label}
                  className={iconButton}
                >
                  <c.icon className="size-[1.125rem]" strokeWidth={1.75} />
                </a>
              </li>
            ))}
            {CONTACT.social.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Skool OS on ${SOCIAL_LABELS[l.platform]}`}
                  title={SOCIAL_LABELS[l.platform]}
                  className={iconButton}
                >
                  <SocialIcon
                    platform={l.platform}
                    className="size-[1.125rem]"
                  />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <FooterColumn
          title="Product"
          links={[
            { label: "Features", href: "#day" },
            { label: "How it works", href: "#how" },
            { label: "Pricing", href: "#pricing" },
            { label: "Questions", href: "#faq" },
          ]}
        />
        <FooterColumn
          title="Get started"
          links={[
            { label: "Request a free trial", href: "/request-trial" },
            { label: "Book a demo", href: DEMO_HREF },
            { label: "Sign in", href: "/login" },
          ]}
        />
        <FooterColumn title="Legal" links={LEGAL} />
      </div>

      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 border-t border-border/70 px-4 py-6 text-sm text-subtle-foreground sm:px-6">
        <p>&copy; {new Date().getFullYear()} Skool OS. All rights reserved.</p>
        <ThemeToggle />
      </div>
    </footer>
  );
}
