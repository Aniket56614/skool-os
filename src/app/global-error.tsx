"use client"; // Error boundaries must be Client Components

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/**
 * Last-resort boundary for errors in the root layout itself, which the
 * `(app)/error.tsx` boundary can't catch. It replaces the root layout, so it
 * renders its own <html>/<body> and can't rely on app components or styles.
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#0e1319", color: "#ebeff2", padding: "4rem 1rem", textAlign: "center" }}>
        <h1 style={{ fontSize: "1.25rem", fontWeight: 600 }}>Something went wrong</h1>
        <p style={{ color: "#a1a1aa" }}>The app hit an unexpected error. Please try again.</p>
        {error.digest ? <p style={{ color: "#71717a", fontSize: "0.75rem" }}>Reference: {error.digest}</p> : null}
        <button type="button" onClick={retry} style={{ marginTop: "1rem", padding: "0.5rem 1rem", borderRadius: "0.375rem", border: "1px solid #3f3f46", background: "transparent", color: "inherit", cursor: "pointer" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
