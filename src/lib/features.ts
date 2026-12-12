import "server-only";

/**
 * Environment-controlled feature flags. Every branch runs the same code; what
 * differs is which environment a server runs as, and that decides each
 * flag's default. An explicit env var overrides the default — except where a
 * feature is locked off for that environment (see `lockedIn`).
 *
 * Flags are read on the server only (never NEXT_PUBLIC_*), so a client can
 * never switch a feature on for itself.
 */

export type AppEnvironment = "production" | "staging" | "development";

const BRANCH_ENVIRONMENTS: Record<string, AppEnvironment> = {
  master: "production",
  main: "production",
  staging: "staging",
};

type ResolvedEnvironment = {
  environment: AppEnvironment;
  /**
   * False when nothing identified the environment and it merely fell back to
   * "production". Locks only apply to a confirmed environment, so an unknown
   * local feature branch can still opt in with an explicit override.
   */
  confirmed: boolean;
};

/**
 * Which environment this server is, in order of precedence:
 *   1. APP_ENV                            — set explicitly per deployment
 *   2. VERCEL_ENV=production              — a Vercel production deployment
 *   3. VERCEL_GIT_COMMIT_REF / GIT_BRANCH — the branch the host deployed
 *   4. BUILD_GIT_BRANCH                   — local git branch at `next dev`/`next build` (next.config.ts)
 * Anything unidentified falls back to "production", so an unconfigured
 * server never exposes a non-production feature by default.
 */
function resolveEnvironment(): ResolvedEnvironment {
  const explicit = process.env.APP_ENV?.trim().toLowerCase();
  if (explicit === "production" || explicit === "staging" || explicit === "development") {
    return { environment: explicit, confirmed: true };
  }
  if (process.env.VERCEL_ENV === "production") return { environment: "production", confirmed: true };

  const branch = (process.env.VERCEL_GIT_COMMIT_REF || process.env.GIT_BRANCH || process.env.BUILD_GIT_BRANCH || "").trim();
  const fromBranch = BRANCH_ENVIRONMENTS[branch];
  return fromBranch ? { environment: fromBranch, confirmed: true } : { environment: "production", confirmed: false };
}

export function appEnvironment(): AppEnvironment {
  return resolveEnvironment().environment;
}

type FeatureDefinition = {
  /** Env var that force-enables ("true") or force-disables ("false") the feature. */
  env: string;
  /** Environments where the feature is on when the env var is not set. */
  defaultOn: AppEnvironment[];
  /** Confirmed environments where the feature is always off, whatever the env var says. */
  lockedIn?: AppEnvironment[];
};

const FEATURES = {
  /** Super Admin "View As" switcher into demo School Admin/Teacher/Student/Parent accounts. */
  viewAs: { env: "FEATURE_VIEW_AS", defaultOn: ["staging"], lockedIn: ["production"] },
  /** Super Admin support login into a real school as its School Admin (read-only or full access, time-limited, logged). */
  supportLogin: { env: "FEATURE_SUPPORT_LOGIN", defaultOn: ["production", "staging", "development"] },
} satisfies Record<string, FeatureDefinition>;

export type Feature = keyof typeof FEATURES;

const warnedLocked = new Set<Feature>();

export function isFeatureEnabled(feature: Feature): boolean {
  const { env, defaultOn, lockedIn = [] } = FEATURES[feature] as FeatureDefinition;
  const { environment, confirmed } = resolveEnvironment();
  const override = process.env[env]?.trim().toLowerCase();

  if (confirmed && lockedIn.includes(environment)) {
    if (override === "true" && !warnedLocked.has(feature)) {
      warnedLocked.add(feature);
      console.warn(`[features] ${env}=true ignored: "${feature}" is locked off in ${environment}.`);
    }
    return false;
  }

  if (override === "true") return true;
  if (override === "false") return false;
  return defaultOn.includes(environment);
}
