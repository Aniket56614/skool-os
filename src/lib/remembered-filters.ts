import "server-only";

import { cookies } from "next/headers";

/**
 * Platform lists (Schools, Tickets) remember their last filters per browser,
 * in a cookie the page reads on the server: coming back from a detail page
 * (or the sidebar) shows the same filtered list, with no flash of the full one.
 * `?reset=1` starts over and the client clears the cookie.
 */

export type ListScope = "schools" | "tickets";

export const filterCookie = (scope: ListScope) => `pf-${scope}`;

export async function rememberedFilters(
  scope: ListScope,
  sp: Record<string, string | string[] | undefined>,
  keys: readonly string[]
): Promise<{ params: Record<string, string>; remembered: boolean; query: string }> {
  const own = Object.fromEntries(keys.flatMap((k) => (typeof sp[k] === "string" && sp[k] ? [[k, sp[k] as string]] : [])));
  // Any filter in the URL (even one left empty by the form) means "exactly this", not "what I had last time".
  if (keys.some((k) => k in sp) || sp.reset) return { params: own, remembered: false, query: new URLSearchParams(own).toString() };

  const raw = (await cookies()).get(filterCookie(scope))?.value;
  if (!raw) return { params: {}, remembered: false, query: "" };
  const saved = new URLSearchParams(raw);
  const params = Object.fromEntries(keys.flatMap((k) => (saved.get(k) ? [[k, saved.get(k)!]] : [])));
  return { params, remembered: Object.keys(params).length > 0, query: new URLSearchParams(params).toString() };
}
