import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { SkoolLogo } from "@/components/brand/skool-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { CampusScene } from "@/components/landing/campus-scene";
import "./auth-shell.css";

const FIGURES = [
  { value: "30+", label: "modules" },
  { value: "13", label: "roles" },
  { value: "1 day", label: "to set up" },
];

/** A focused form workspace beside an original, pausable Three.js gateway. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-shell grid min-h-dvh lg:grid-cols-2">
      <div className="auth-form-column flex min-w-0 flex-col px-6 py-7 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between gap-4">
          <Link href="/" aria-label="Skool OS home"><SkoolLogo className="text-lg" /></Link>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center py-14">
          <div className="auth-form-card w-full max-w-sm"><p className="auth-workspace-label"><span /> Your school workspace</p>{children}</div>
        </main>
        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" /> Protected sign-in. Your data stays within your school.
        </p>
      </div>
      <aside className="auth-product-panel brand-panel hidden lg:grid">
        <div className="auth-art-heading">
          <p className="auth-art-eyebrow"><span /> A new day. In sync.</p>
          <h2>Good days.<br /><span>Great beginnings.</span></h2>
          <p>One place for the people, records and possibilities that make your school.</p>
        </div>
        <CampusScene variant="portal" />
        <dl className="auth-art-facts">
          {FIGURES.map((figure) => <div key={figure.label}><dt>{figure.label}</dt><dd>{figure.value}</dd></div>)}
        </dl>
      </aside>
    </div>
  );
}
