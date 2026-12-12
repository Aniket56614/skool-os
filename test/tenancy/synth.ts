/**
 * Builds inputs that get past an action's validation without knowing its
 * schema: call it, read the zod issues it raised (through zod's global error
 * hook), fill in what each issue asks for, and call again. Ids are supplied
 * by the caller, so a test can fill every `…Id` field with another school's.
 */
import { z } from "zod";

type Issue = {
  code: string;
  path?: PropertyKey[];
  expected?: string;
  origin?: string;
  format?: string;
  pattern?: RegExp | string;
  values?: unknown[];
  minimum?: number | bigint | Date;
  maximum?: number | bigint | Date;
  keys?: string[];
  errors?: Issue[][];
};

let recording: Issue[] | null = null;
z.config({
  customError: (iss) => {
    recording?.push(iss as unknown as Issue);
    return undefined;
  },
});

/** Runs `work`, returning the zod issues it raised along with its result. */
export async function withIssues<T>(work: () => Promise<T>): Promise<{ result: T | undefined; error: unknown; issues: Issue[] }> {
  const issues: Issue[] = [];
  recording = issues;
  try {
    return { result: await work(), error: undefined, issues };
  } catch (error) {
    return { result: undefined, error, issues };
  } finally {
    recording = null;
  }
}

const today = new Date().toISOString().slice(0, 10);

let fuzzCounter = 0;
/** Plain text that differs on every call, so "a … with this name already exists" doesn't stop an action early. */
export const fuzzText = () => `Fuzz value ${++fuzzCounter}`;
/** Strings tried against a regex field, most specific first. */
const PATTERN_SAMPLES = [today, today.slice(0, 7), "09:00", "9876543210", "+919876543210", "#2563EB", "2026-27", "2026", "ABC-123", "A1", "A", "a", "1", "10", "x@school.test", "https://example.test", "MON", "Monday"];

function sampleForPattern(pattern: RegExp | string | undefined): string | undefined {
  if (!pattern) return undefined;
  const re = typeof pattern === "string" ? new RegExp(pattern.replace(/^\/(.*)\/[a-z]*$/, "$1")) : pattern;
  return PATTERN_SAMPLES.find((s) => re.test(s));
}

/** What to put at `path`, given the issue raised there. `id(key)` supplies an id for a field named `key`. */
function fix(issue: Issue, key: string, current: unknown, id: (key: string) => string): unknown | typeof SKIP {
  const lower = key.toLowerCase();
  switch (issue.code) {
    case "invalid_type":
      switch (issue.expected) {
        case "string":
          if (/ids$/i.test(key)) return id(key.replace(/s$/, ""));
          if (/id$/i.test(key)) return id(key);
          if (lower.includes("email")) return "fuzz@school.test";
          if (lower.includes("phone")) return "9876543210";
          if (lower.includes("date") || lower === "from" || lower === "to" || lower === "on" || lower === "day") return today;
          if (lower.includes("time")) return "09:00";
          return fuzzText();
        case "number":
        case "int":
          return 1;
        case "boolean":
          return true;
        case "date":
          return new Date();
        case "array":
          return /ids$/i.test(key) ? [id(key.replace(/s$/, ""))] : [];
        case "object":
        case "record":
          return {};
        case "bigint":
          return BigInt(1);
        default:
          return SKIP;
      }
    case "invalid_value":
      return issue.values?.length ? issue.values[0] : SKIP;
    case "invalid_format":
      if (issue.format === "email") return "fuzz@school.test";
      if (issue.format === "url") return "https://example.test";
      if (issue.format === "date") return today;
      if (issue.format === "datetime") return new Date().toISOString();
      return sampleForPattern(issue.pattern) ?? SKIP;
    case "too_small":
      if (issue.origin === "string") return String(current ?? fuzzText()).padEnd(Number(issue.minimum ?? 1), "x");
      if (issue.origin === "number") return Number(issue.minimum ?? 1) + (issue.code === "too_small" ? 0 : 1) || 1;
      if (issue.origin === "array") return [...(Array.isArray(current) ? current : []), /ids$/i.test(key) ? id(key.replace(/s$/, "")) : {}];
      if (issue.origin === "date") return new Date(Number(issue.minimum ?? Date.now()) + 86_400_000);
      return SKIP;
    case "too_big":
      if (issue.origin === "string") return String(current ?? "").slice(0, Number(issue.maximum ?? 1));
      if (issue.origin === "number") return Number(issue.maximum ?? 1);
      if (issue.origin === "array") return Array.isArray(current) ? current.slice(0, Number(issue.maximum ?? 1)) : [];
      return SKIP;
    default:
      return SKIP;
  }
}
const SKIP = Symbol("skip");

function getAt(root: unknown, path: PropertyKey[]): unknown {
  return path.reduce<unknown>((node, k) => (node && typeof node === "object" ? (node as Record<PropertyKey, unknown>)[k] : undefined), root);
}

function setAt(root: Record<PropertyKey, unknown>, path: PropertyKey[], value: unknown) {
  let node: Record<PropertyKey, unknown> = root;
  for (let i = 0; i < path.length - 1; i++) {
    const k = path[i];
    if (!node[k] || typeof node[k] !== "object") node[k] = typeof path[i + 1] === "number" ? [] : {};
    node = node[k] as Record<PropertyKey, unknown>;
  }
  node[path[path.length - 1]] = value;
}

/**
 * Applies the fixes for `issues` to `input` (a mutable object tree wrapping the
 * action's arguments). Returns whether anything changed.
 */
export function applyFixes(input: Record<PropertyKey, unknown>, issues: Issue[], argIndexOf: (iss: Issue) => number | null, id: (key: string) => string): boolean {
  let changed = false;
  const flat = issues.flatMap((iss) => (iss.code === "invalid_union" && iss.errors?.[0] ? iss.errors[0].map((e) => ({ ...e, path: [...(iss.path ?? []), ...(e.path ?? [])] })) : [iss]));
  for (const iss of flat) {
    const arg = argIndexOf(iss);
    if (arg === null) continue;
    const path: PropertyKey[] = [arg, ...(iss.path ?? [])];
    if (iss.code === "unrecognized_keys") {
      const obj = getAt(input, path) as Record<string, unknown> | undefined;
      for (const k of iss.keys ?? []) if (obj && k in obj) delete obj[k];
      changed = true;
      continue;
    }
    const key = String([...path].reverse().find((k) => typeof k === "string") ?? "value");
    const current = getAt(input, path);
    const value = fix(iss, key, current, id);
    if (value === SKIP) continue;
    if (path.length === 1) input[arg] = value;
    else setAt(input, path, value);
    changed = true;
  }
  return changed;
}
