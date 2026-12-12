import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { DB_URL_FILE, SAFE_ENV } from "./env";
import { requestCookies } from "./request";

Object.assign(process.env, SAFE_ENV);
const url = readFileSync(resolve(__dirname, "../..", DB_URL_FILE), "utf8").trim();
if (!/127\.0\.0\.1/.test(url)) throw new Error("The tenancy suite only runs against its local throwaway database.");
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;

/** What Next's redirect()/notFound() throw; tests treat both as "access refused". */
export class NavigationThrow extends Error {
  constructor(readonly kind: "redirect" | "notFound", readonly target?: string) {
    super(kind === "redirect" ? `NEXT_REDIRECT ${target}` : "NEXT_NOT_FOUND");
  }
}
(globalThis as Record<string, unknown>).__NavigationThrow = NavigationThrow;

vi.mock("next/headers", () => ({
  cookies: async () => requestCookies(),
  headers: async () => new Headers({ "user-agent": "tenancy-suite", "x-forwarded-for": "127.0.0.1" }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  updateTag: () => {},
  unstable_noStore: () => {},
}));

vi.mock("next/navigation", () => {
  const Nav = (globalThis as Record<string, unknown>).__NavigationThrow as typeof NavigationThrow;
  return {
    redirect: (to: string) => {
      throw new Nav("redirect", to);
    },
    permanentRedirect: (to: string) => {
      throw new Nav("redirect", to);
    },
    notFound: () => {
      throw new Nav("notFound");
    },
    forbidden: () => {
      throw new Nav("notFound");
    },
    unauthorized: () => {
      throw new Nav("notFound");
    },
    useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }),
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
    useSelectedLayoutSegment: () => null,
    useSelectedLayoutSegments: () => [],
  };
});

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  // after(): run the work now, so its writes are part of what the test checks.
  return { ...actual, after: (work: (() => unknown) | Promise<unknown>) => void Promise.resolve(typeof work === "function" ? work() : work).catch(() => {}) };
});
