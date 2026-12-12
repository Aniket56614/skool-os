"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Remembered filters (cookie, read on the server)
// ---------------------------------------------------------------------------

/** Saves the list's current filters for next time (or forgets them on reset). Renders nothing. */
export function RememberFilters({ scope, query, reset }: { scope: "schools" | "tickets"; query: string; reset: boolean }) {
  useEffect(() => {
    const name = `pf-${scope}`;
    if (reset || !query) document.cookie = `${name}=; path=/platform; max-age=0; samesite=lax`;
    else document.cookie = `${name}=${encodeURIComponent(query)}; path=/platform; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
  }, [scope, query, reset]);
  return null;
}

// ---------------------------------------------------------------------------
// The school list you came from (session storage), for previous / next
// ---------------------------------------------------------------------------

const LIST_KEY = "platform:school-list";
const LIST_EVENT = "platform-school-list";

type StoredList = { ids: string[]; label: string };

function readList(): string {
  try {
    return sessionStorage.getItem(LIST_KEY) ?? "";
  } catch {
    return "";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(LIST_EVENT, onChange);
  return () => window.removeEventListener(LIST_EVENT, onChange);
}

/** Remembers the order of the schools on screen, so a school's page can step to the next one. Renders nothing. */
export function RememberSchoolList({ ids, label }: { ids: string[]; label: string }) {
  useEffect(() => {
    try {
      sessionStorage.setItem(LIST_KEY, JSON.stringify({ ids, label } satisfies StoredList));
      window.dispatchEvent(new Event(LIST_EVENT));
    } catch {
      // Storage blocked: previous/next just doesn't show.
    }
  }, [ids, label]);
  return null;
}

/** "‹ 3 of 12 ›" through the list the user came from; hidden when the school isn't in it. */
export function SchoolPager({ schoolId, tab }: { schoolId: string; tab: string | null }) {
  const raw = useSyncExternalStore(subscribe, readList, () => "");
  let list: StoredList | null = null;
  try {
    list = raw ? (JSON.parse(raw) as StoredList) : null;
  } catch {
    list = null;
  }
  const index = list?.ids.indexOf(schoolId) ?? -1;
  if (!list || index < 0 || list.ids.length < 2) return null;
  const href = (id: string) => `/platform/schools/${id}${tab ? `?tab=${tab}` : ""}`;
  const prev = list.ids[index - 1];
  const next = list.ids[index + 1];
  const step = "flex size-8 items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground";
  return (
    <nav aria-label="Step through the school list" className="flex items-center gap-1.5">
      {prev ? (
        <Link href={href(prev)} className={step} aria-label="Previous school" scroll={false}>
          <ChevronLeft className="size-4" />
        </Link>
      ) : (
        <span aria-hidden className={cn(step, "opacity-40")}>
          <ChevronLeft className="size-4" />
        </span>
      )}
      <span className="px-1 text-[0.8125rem] text-muted-foreground tabular-nums" title={list.label}>
        {index + 1} of {list.ids.length}
      </span>
      {next ? (
        <Link href={href(next)} className={step} aria-label="Next school" scroll={false}>
          <ChevronRight className="size-4" />
        </Link>
      ) : (
        <span aria-hidden className={cn(step, "opacity-40")}>
          <ChevronRight className="size-4" />
        </span>
      )}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Switch to another school
// ---------------------------------------------------------------------------

export type SwitcherSchool = { id: string; name: string; place: string | null; active: boolean };

/** A searchable list of every school, from the school page header. Keeps the open tab. */
export function SchoolSwitcher({ current, schools, tab }: { current: string; schools: SwitcherSchool[]; tab: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const needle = q.trim().toLowerCase();
  const shown = (needle ? schools.filter((s) => s.name.toLowerCase().includes(needle) || s.place?.toLowerCase().includes(needle)) : schools).slice(0, 50);
  const go = (id: string) => {
    setOpen(false);
    setQ("");
    router.push(`/platform/schools/${id}${tab ? `?tab=${tab}` : ""}`);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" size="sm" aria-label="Switch to another school" />}>
        Switch school <ChevronDown className="opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(22rem,calc(100vw-1.5rem))] gap-0 p-0">
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(shown.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && shown[active]) {
                e.preventDefault();
                go(shown[active].id);
              }
            }}
            placeholder="Find a school…"
            aria-label="Find a school"
            className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle-foreground"
          />
        </div>
        <ul role="listbox" aria-label="Schools" className="max-h-80 overflow-y-auto p-1.5 [scrollbar-width:thin]">
          {shown.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted-foreground">No school matches.</li> : null}
          {shown.map((s, i) => (
            <li key={s.id} role="option" aria-selected={s.id === current}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => go(s.id)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm", i === active ? "bg-accent text-foreground" : "text-muted-foreground")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{s.name}</span>
                  <span className="block truncate text-xs">
                    {s.place ?? "No city"}
                    {s.active ? "" : " · inactive"}
                  </span>
                </span>
                {s.id === current ? <Check className="size-4 shrink-0 text-primary" aria-label="Current school" /> : null}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
