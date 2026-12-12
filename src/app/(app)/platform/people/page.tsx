import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Search, UserSearch } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { ROLE_LABELS } from "@/lib/rbac";
import { currentLockouts } from "@/lib/auth/login-throttle";
import { searchPeople, type PersonKind } from "@/lib/platform-people";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Heading, PlatformHero, QuietEmpty } from "@/components/platform/page-hero";
import { MetaPill, ROW_FX } from "@/components/platform/platform-ui";
import { SignOutUserButton, UnlockButton } from "@/components/platform/security-controls";

const LIMIT = 25;

type Kind = PersonKind;
const KIND_LABELS: Record<Kind, string> = { parent: "Parents", student: "Students", staff: "Staff", login: "Other logins" };
const KINDS = Object.keys(KIND_LABELS) as Kind[];

function initials(name: string) {
  const parts = name.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export default async function PlatformPeoplePage({ searchParams }: PageProps<"/platform/people">) {
  await requirePermission("platform.support");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const kind = KINDS.includes(sp.type as Kind) ? (sp.type as Kind) : null;
  const results = q.length >= 3 ? await searchPeople(q, LIMIT) : null;
  const locked = results?.some((p) => p.login) ? new Set((await currentLockouts()).filter((l) => l.kind === "email").map((l) => l.value)) : new Set<string>();
  const counts = Object.fromEntries(KINDS.map((k) => [k, results?.filter((p) => p.kind === k).length ?? 0])) as Record<Kind, number>;
  const shown = results?.filter((p) => !kind || p.kind === kind) ?? [];
  const href = (k: Kind | null) => `/platform/people?q=${encodeURIComponent(q)}${k ? `&type=${k}` : ""}`;

  return (
    <div>
      <PlatformHero
        title="Find anyone, in any school."
        description="Search parents, students, staff and logins across every school by name, phone, email, admission number or employee ID."
      >
        <form role="search" className="flex items-center gap-2 rounded-2xl border bg-card p-2 pl-4 transition-shadow focus-within:border-primary/50 focus-within:shadow-[0_0_0_4px_color-mix(in_oklch,var(--primary)_14%,transparent)]">
          <Search className="size-4.5 shrink-0 text-subtle-foreground" aria-hidden />
          <label htmlFor="people-q" className="sr-only">
            Search people
          </label>
          <input
            id="people-q"
            name="q"
            defaultValue={q}
            autoFocus
            autoComplete="off"
            placeholder="98765 43210, anita@example.com or Anita Sharma"
            className="min-h-10 min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-subtle-foreground"
          />
          <Button type="submit" className="rounded-xl">
            Search
          </Button>
        </form>
      </PlatformHero>

      {results === null ? (
        q ? (
          <p className="text-sm text-muted-foreground">Type at least 3 characters.</p>
        ) : (
          <QuietEmpty icon={<UserSearch />} title="Which school is this parent in?">
            A phone number is the quickest way in: type it with or without +91, spaces or a leading 0. Names match on every word, so &ldquo;anita
            sharma&rdquo; finds Anita Sharma in any school. Results show the school, how they&apos;re linked, and their login, so you can sign them out or
            unlock them from here.
          </QuietEmpty>
        )
      ) : results.length === 0 ? (
        <QuietEmpty icon={<UserSearch />} title={`Nobody matches “${q}”`}>
          Check the spelling, try just the last name, or search by phone number instead.
        </QuietEmpty>
      ) : (
        <section>
          <nav aria-label="Filter by type" className="mb-5 flex flex-wrap gap-2">
            {[null, ...KINDS].map((k) => {
              const n = k ? counts[k] : results.length;
              if (k && n === 0) return null;
              const active = kind === k;
              return (
                <Link
                  key={k ?? "all"}
                  href={href(k)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    active ? "border-primary/40 bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground"
                  )}
                >
                  {k ? KIND_LABELS[k] : "Everyone"}
                  <span className="font-semibold tabular-nums">{n >= LIMIT ? `${n}+` : n}</span>
                </Link>
              );
            })}
          </nav>

          <Heading count={shown.length}>{kind ? KIND_LABELS[kind] : "Everyone"}</Heading>
          <ul className="surface divide-y divide-border overflow-hidden">
            {shown.map((p) => (
              <li key={p.key} className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5", ROW_FX)}>
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                    {initials(p.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium wrap-anywhere">
                      {p.name}
                      <span className="ml-2 text-[0.8125rem] font-normal text-subtle-foreground">
                        {p.kind === "parent" ? p.note : p.kind === "student" ? "Student" : p.kind === "staff" ? "Staff" : "Login"}
                        {p.kind !== "parent" && p.note ? ` · ${p.note}` : ""}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] text-muted-foreground wrap-anywhere">
                      <Link href={`/platform/schools/${p.school.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                        {p.school.name}
                      </Link>
                      {p.details.map((d) => (
                        <span key={d}> · {d}</span>
                      ))}
                    </p>
                    {p.login ? (
                      <p className="mt-1 text-xs text-subtle-foreground wrap-anywhere">
                        {p.login.email} · {ROLE_LABELS[p.login.role]} ·{" "}
                        {p.login.lastLoginAt ? `signed in ${formatDistanceToNow(p.login.lastLoginAt, { addSuffix: true })}` : "never signed in"}
                      </p>
                    ) : null}
                  </div>
                </div>
                {p.login ? (
                  <div className="flex flex-wrap items-center gap-2 pl-12 sm:shrink-0 sm:justify-end sm:pl-0">
                    {!p.login.isActive ? <MetaPill tone="muted">Deactivated</MetaPill> : null}
                    {locked.has(p.login.email) ? (
                      <>
                        <MetaPill tone="danger">Locked out</MetaPill>
                        <UnlockButton kind="email" value={p.login.email} />
                      </>
                    ) : null}
                    {p.login.isActive && p.login.lastLoginAt ? <SignOutUserButton userId={p.login.id} /> : null}
                  </div>
                ) : (
                  <span className="pl-12 text-xs text-subtle-foreground sm:shrink-0 sm:pl-0">No login</span>
                )}
              </li>
            ))}
          </ul>
          {results.length >= LIMIT ? <p className="mt-3 text-xs text-muted-foreground">Showing the first matches of each type. Narrow the search to see more.</p> : null}
        </section>
      )}
    </div>
  );
}
