export type SortDir = "asc" | "desc";

/**
 * Parses a `?sort=field:dir` search param, falling back when the field isn't
 * one the page knows how to sort by.
 */
export function readSort<F extends string>(raw: unknown, fields: readonly F[], fallback: `${F}:${SortDir}`) {
  const value = typeof raw === "string" ? raw : fallback;
  const [field, dir] = value.split(":");
  if (fields.includes(field as F) && (dir === "asc" || dir === "desc")) {
    return { value, field: field as F, dir: dir as SortDir };
  }
  const [fbField, fbDir] = fallback.split(":") as [F, SortDir];
  return { value: fallback, field: fbField, dir: fbDir };
}
