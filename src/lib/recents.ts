/**
 * "Recent items" for the command palette. Stored per browser in
 * localStorage (a convenience, not data): every access is guarded because
 * storage can be unavailable (private mode, blocked site data).
 */
export type RecentItem = { href: string; title: string; subtitle?: string; kind: "page" | "student" | "staff" | "class" | "book" | "lab" | "school" | "person" };

const KEY = "school-os:recents";
const MAX = 6;

export function readRecents(): RecentItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as RecentItem[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecent(item: RecentItem) {
  try {
    const next = [item, ...readRecents().filter((r) => r.href !== item.href)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable — recents are optional */
  }
}
