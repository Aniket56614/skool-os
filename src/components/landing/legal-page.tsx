import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";
import { SkoolLogo } from "@/components/brand/skool-logo";
import { LegalToc } from "@/components/landing/legal-toc";

export type LegalSection = { id: string; title: string; content: React.ReactNode };

const CONTACT_EMAIL = "ayushsinghrajput9801@gmail.com";

const HEADER_LINKS = [
  { label: "Terms of Use", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Sitemap", href: "/sitemap" },
];

/**
 * Frame shared by the public info pages (Terms, Privacy, Sitemap): header,
 * a title band in the landing page's style, the page body, and a footer.
 */
export function InfoShell({
  title,
  updated,
  intro,
  below,
  children,
}: {
  title: string;
  updated?: string;
  intro: React.ReactNode;
  /** Extra content inside the title band, under the intro. */
  below?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-(--z-header) border-b border-border/70 bg-background/85 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
          <Link href="/" aria-label="Skool OS home" className="shrink-0">
            <SkoolLogo className="text-base" />
          </Link>
          <nav aria-label="Site information" className="flex items-center gap-1 overflow-x-auto text-sm">
            {HEADER_LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={l.label === title ? "page" : undefined}
                className="shrink-0 rounded-lg px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-surface-raised aria-[current=page]:text-foreground"
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {/* Title band */}
      <section className="relative isolate overflow-clip border-b border-border/70">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(to_right,oklch(0.95_0.02_250/0.045)_1px,transparent_1px),linear-gradient(to_bottom,oklch(0.95_0.02_250/0.045)_1px,transparent_1px)] mask-[radial-gradient(ellipse_70%_80%_at_30%_0%,black_30%,transparent_75%)] bg-size-[56px_56px]"
        />
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-12 sm:px-6 lg:pt-20 lg:pb-16">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="size-3.5" /> Back to home
          </Link>
          <h1 className="mt-8 font-heading text-[clamp(2.5rem,1.6rem+3vw,4rem)] leading-none font-semibold tracking-[-0.04em]">{title}</h1>
          {updated && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface/60 px-3 py-1 text-xs text-muted-foreground">
              <span className="size-1.5 rounded-full bg-primary" />
              Last updated {updated}
            </p>
          )}
          <div className="mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">{intro}</div>
          {below}
        </div>
      </section>

      {children}

      <footer className="border-t border-border/70 bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-subtle-foreground sm:px-6">
          <p>&copy; {new Date().getFullYear()} Skool OS. All rights reserved.</p>
          <nav aria-label="Footer" className="flex gap-6">
            {HEADER_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="transition-colors hover:text-foreground">
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Terms of Use and Privacy Policy: key points, a contents list, numbered sections. */
export function LegalPage({
  title,
  updated,
  intro,
  highlights,
  sections,
  related,
}: {
  title: string;
  updated: string;
  intro: React.ReactNode;
  /** Optional key points shown as cards above the text. */
  highlights?: { title: string; body: string }[];
  sections: LegalSection[];
  /** The other legal page, linked at the end. */
  related: { label: string; href: string; body: string };
}) {
  return (
    <InfoShell
      title={title}
      updated={updated}
      intro={intro}
      below={
        highlights && (
          <ul className="mt-10 grid gap-3 sm:grid-cols-3">
            {highlights.map((h) => (
              <li key={h.title} className="lp-notch">
                <div>
                  <p className="font-heading text-base font-semibold tracking-[-0.01em]">{h.title}</p>
                  <p className="mt-1.5 text-sm text-pretty text-muted-foreground">{h.body}</p>
                </div>
              </li>
            ))}
          </ul>
        )
      }
    >
      {/* Body: contents on the left, the text on the right */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-16 lg:py-20">
        <aside className="hidden lg:block">
          <div className="sticky top-28">
            <LegalToc items={sections.map(({ id, title }) => ({ id, title }))} />
          </div>
        </aside>

        <div className="max-w-176">
          <div className="space-y-12">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="scroll-mt-24">
                <h2 className="flex items-baseline gap-3 font-heading text-2xl font-semibold tracking-[-0.02em]">
                  <span className="text-base font-medium text-primary tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  {s.title}
                </h2>
                <div className="mt-4 space-y-3 leading-relaxed text-pretty text-muted-foreground [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline [&_li]:pl-1 [&_li::marker]:text-primary [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {s.content}
                </div>
              </section>
            ))}
          </div>

          <div className="mt-16 grid gap-3 sm:grid-cols-2">
            <Link href={related.href} className="group rounded-2xl border border-border-strong bg-card p-6 transition-colors hover:border-primary/50">
              <p className="text-sm text-subtle-foreground">Also read</p>
              <p className="mt-1 font-heading text-lg font-semibold tracking-[-0.01em] transition-colors group-hover:text-primary">{related.label}</p>
              <p className="mt-2 text-sm text-pretty text-muted-foreground">{related.body}</p>
            </Link>
            <div className="rounded-2xl border border-border-strong bg-card p-6">
              <p className="text-sm text-subtle-foreground">Questions?</p>
              <p className="mt-1 font-heading text-lg font-semibold tracking-[-0.01em]">Write to us</p>
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border-strong px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:bg-primary/10 hover:text-primary"
              >
                <Mail className="size-4" strokeWidth={1.75} />
                Email us
              </a>
            </div>
          </div>
        </div>
      </main>
    </InfoShell>
  );
}
