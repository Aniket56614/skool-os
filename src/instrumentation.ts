import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry-options";

export function register() {
  // Same options on both server runtimes (Node.js pages/actions, edge proxy).
  Sentry.init(sentryOptions);
}

/** Reports errors thrown in Server Components, Route Handlers, Server Actions and the proxy. */
export const onRequestError = Sentry.captureRequestError;
