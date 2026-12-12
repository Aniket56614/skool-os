/**
 * Shared Sentry options for the server, edge and browser SDKs.
 *
 * Error reporting is off unless NEXT_PUBLIC_SENTRY_DSN is set, so local
 * development and tests never send events. The app holds student and guardian
 * records, so default PII (IP addresses, cookies, request bodies) is never
 * attached and Session Replay is not enabled.
 */
export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;

export const sentryOptions = {
  dsn: sentryDsn,
  enabled: Boolean(sentryDsn),
  sendDefaultPii: false,
  // Performance traces are sampled; errors are always sent.
  tracesSampleRate: 0.1,
};
