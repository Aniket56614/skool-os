"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Names for detail pages in the topbar breadcrumb. The trail is built from
 * the URL, so a record's page reads "Schools / Details" unless the page says
 * what it is: rendering <CrumbLabel id={school.id} label={school.name} tab="Plan & billing" />
 * turns it into "Schools / Demo School / Plan & billing".
 */

type Entry = { label: string; tab?: string | null };

let labels = new Map<string, Entry>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => labels;
const getServerSnapshot = () => labels;

/** Declares the name (and open tab) of the record whose id appears in the URL. Renders nothing. */
export function CrumbLabel({ id, label, tab }: { id: string; label: string; tab?: string | null }) {
  useEffect(() => {
    labels = new Map(labels).set(id, { label, tab });
    emit();
    return () => {
      const next = new Map(labels);
      next.delete(id);
      labels = next;
      emit();
    };
  }, [id, label, tab]);
  return null;
}

/** Applies declared names to a URL-built trail: an id segment's "Details" becomes the name, plus the open tab. */
export function useNamedCrumbs<T extends { label: string; href?: string }>(crumbs: T[], pathname: string): { label: string; href?: string }[] {
  const map = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (map.size === 0) return crumbs;
  const segments = pathname.split("/").filter(Boolean);
  const named = segments.map((s) => map.get(s)).filter((e): e is Entry => !!e);
  if (named.length === 0) return crumbs;
  const out: { label: string; href?: string }[] = [];
  let used = 0;
  for (const c of crumbs) {
    if (c.label === "Details" && named[used]) {
      const entry = named[used++];
      const isLast = c === crumbs.at(-1);
      // The record's own page links back to its first tab once a later tab is open.
      out.push({ label: entry.label, href: isLast && entry.tab ? pathname : c.href });
      if (isLast && entry.tab) out.push({ label: entry.tab });
    } else out.push(c);
  }
  return out;
}
