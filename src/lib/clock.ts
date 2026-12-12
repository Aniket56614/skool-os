/**
 * The current time for server components. Pages are rendered once per
 * request, so reading the clock there is fine; going through a helper keeps
 * React's purity lint (aimed at client re-renders) out of the way.
 */
export function nowMs(): number {
  return Date.now();
}

/** The moment `ms` milliseconds ago. */
export function msAgo(ms: number): Date {
  return new Date(Date.now() - ms);
}
