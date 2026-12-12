import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { InfoShell } from "@/components/landing/legal-page";

export const metadata = { title: "Sitemap" };

// The human-readable sitemap; search engines read /sitemap.xml (app/sitemap.ts).
const GROUPS = [
  {
    title: "Product",
    description: "What Skool OS does and how it works.",
    links: [
      { label: "Home", href: "/", body: "The overview of Skool OS." },
      { label: "Features", href: "/#day", body: "A school day on Skool OS, screen by screen." },
      { label: "How it works", href: "/#how", body: "From sign-up to the first register." },
      { label: "Pricing", href: "/#pricing", body: "Plans and what each one includes." },
      { label: "Questions", href: "/#faq", body: "What schools ask before they switch." },
    ],
  },
  {
    title: "Get started",
    description: "Try Skool OS, or sign in to your school.",
    links: [
      { label: "Request a free trial", href: "/request-trial", body: "We set up your school, usually within a working day." },
      { label: "Book a demo", href: "/request-trial?type=demo", body: "A walkthrough with your school in mind." },
      { label: "Sign in", href: "/login", body: "For staff, parents and students." },
      { label: "Forgot password", href: "/forgot-password", body: "Reset your password by email." },
    ],
  },
  {
    title: "Legal",
    description: "How Skool OS handles your information, and the rules for using it.",
    links: [
      { label: "Privacy Policy", href: "/privacy", body: "What we hold, who can see it, and your choices." },
      { label: "Terms of Use", href: "/terms", body: "Accounts, plans and billing, and responsibilities." },
    ],
  },
];

export default function SitemapPage() {
  return (
    <InfoShell title="Sitemap" intro={<p>Every public page on the Skool OS site, in one place.</p>}>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-16 px-4 py-14 sm:px-6 lg:py-20">
        {GROUPS.map((g) => (
          <section key={g.title} aria-labelledby={`sm-${g.title}`} className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-16">
            <div>
              <h2 id={`sm-${g.title}`} className="font-heading text-2xl font-semibold tracking-[-0.02em]">
                {g.title}
              </h2>
              <p className="mt-2 text-sm text-pretty text-muted-foreground">{g.description}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {g.links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="group flex h-full items-start justify-between gap-4 rounded-2xl border border-border-strong bg-card p-5 transition-colors hover:border-primary/50 hover:bg-primary/5"
                  >
                    <span>
                      <span className="block font-heading text-lg font-semibold tracking-[-0.01em] transition-colors group-hover:text-primary">{l.label}</span>
                      <span className="mt-1 block text-sm text-pretty text-muted-foreground">{l.body}</span>
                    </span>
                    <ArrowUpRight className="mt-1 size-4 shrink-0 text-subtle-foreground transition-colors group-hover:text-primary" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <p className="border-t border-border/70 pt-8 text-sm text-subtle-foreground">
          For search engines, there&apos;s also a machine-readable version at{" "}
          <a href="/sitemap.xml" className="text-primary underline-offset-4 hover:underline">
            sitemap.xml
          </a>
          .
        </p>
      </main>
    </InfoShell>
  );
}
