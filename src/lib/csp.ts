/**
 * Per-request Content-Security-Policy for HTML pages, set by `src/proxy.ts`.
 *
 * Scripts only run if they carry this request's nonce (Next.js stamps it on its
 * own scripts) — injected markup
 * can't execute. Styles allow 'unsafe-inline' because React `style` props and
 * the UI libraries rely on inline style attributes, which nonces can't cover.
 * UploadThing hosts are allowed for uploads (connect) and serving files (img).
 * When Sentry is configured, the browser SDK may send events to the DSN's
 * ingest host (connect). Razorpay Checkout (online fee payment) is loaded by
 * our own nonce'd code, so 'strict-dynamic' covers its script; its frame, API
 * calls and images need these hosts.
 */
const RAZORPAY = "https://checkout.razorpay.com https://api.razorpay.com https://*.razorpay.com";
export function buildContentSecurityPolicy(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  const sentry = sentryIngestOrigin();
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: https://utfs.io https://*.ufs.sh ${RAZORPAY}`,
    "font-src 'self'",
    `connect-src 'self' https://*.uploadthing.com https://*.ingest.uploadthing.com https://utfs.io https://*.ufs.sh ${RAZORPAY}${sentry ? ` ${sentry}` : ""}${isDev ? " ws: wss:" : ""}`,
    "media-src 'self' https://utfs.io https://*.ufs.sh",
    // Razorpay Checkout opens in a frame for fee payments.
    `frame-src ${RAZORPAY}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

function sentryIngestOrigin(): string | null {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return null;
  try {
    return new URL(dsn).origin;
  } catch {
    return null;
  }
}

export function createNonce(): string {
  return btoa(crypto.randomUUID());
}
