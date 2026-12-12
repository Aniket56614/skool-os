import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { execSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import path from "node:path";

/**
 * The git branch this server was started/built from, used by
 * `src/lib/features.ts` to pick per-environment feature defaults. Deployed
 * builds often have no .git directory; that yields "" and the platform's own
 * branch variable (or APP_ENV) is used instead.
 */
function currentGitBranch(): string {
  try {
    return execSync("git rev-parse --abbrev-ref HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

/**
 * Headers sent on every response. The page Content-Security-Policy carries a
 * per-request nonce, so it's set in `src/proxy.ts` (see `src/lib/csp.ts`);
 * API responses are data only and get a lock-down policy here instead.
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
];

/** This machine's LAN addresses, so a phone on the same Wi-Fi (e.g. scanning an ID card QR) can load the dev server. */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => a!.address);
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Pin the project root. Without it, a stray package-lock.json in a parent folder
  // (e.g. the home directory) makes Next treat that folder as the root, which fails
  // with "An IO error occurred while attempting to create and acquire the lockfile".
  turbopack: { root: path.join(__dirname) },
  // Sentry's build-time plugin imports the Sentry CLI, whose package points its
  // types at a file it doesn't ship; Next 16.4's Turbopack follows that into the
  // server bundle and fails. Neither runs in the app, so leave them unbundled.
  serverExternalPackages: ["@sentry/bundler-plugins", "sentry"],
  allowedDevOrigins: ["127.0.0.1", "[::1]", ...lanAddresses()],
  env: {
    BUILD_GIT_BRANCH: currentGitBranch(),
  },
  async redirects() {
    // School Insights used to live under the dashboard; keep old bookmarks working.
    return [{ source: "/dashboard/executive", destination: "/insights", permanent: true }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        source: "/api/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'; sandbox" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      // Logo images are embedded in emails, which webmail loads from another origin.
      { source: "/brand/:path*", headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }] },
    ];
  },
};

/**
 * Source maps are uploaded to Sentry only when SENTRY_AUTH_TOKEN, SENTRY_ORG
 * and SENTRY_PROJECT are set at build time; otherwise the build is unchanged
 * apart from the SDK being bundled.
 */
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  sourcemaps: { deleteSourcemapsAfterUpload: true },
});
