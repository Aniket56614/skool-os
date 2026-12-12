import "server-only";

import { networkInterfaces } from "node:os";
import { appEnvironment } from "@/lib/features";

function isLocalHost(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(hostname);
}

/** This deployment's own public URL on Vercel (from Vercel's system env vars), or null off Vercel. */
function vercelUrl(): string | null {
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
      : process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
  return host ? `https://${host}` : null;
}

/**
 * Base URL for links in emails. Never guessed outside development — a wrong host would send users elsewhere.
 * On Vercel a missing or `localhost` APP_URL (e.g. copied from a local .env) falls back to the
 * deployment's own URL, which Vercel itself provides, so links never point at the reader's machine.
 */
export function appUrl(): string {
  let url = process.env.APP_URL?.trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
  // "school.example.com" without a scheme makes links mail clients can't open.
  if (url && !/^https?:\/\//i.test(url)) url = `${isLocalHost(url.split(/[:/]/)[0]) ? "http" : "https"}://${url}`;
  const vercel = vercelUrl();
  if (url && !(vercel && isLocalHost(new URL(url).hostname))) return url;
  if (vercel) return vercel;
  if (appEnvironment() === "development") return "http://localhost:3000";
  throw new Error("APP_URL must be set to build links in emails.");
}

/**
 * Base URL for links opened on another device, such as a phone scanning a
 * printed QR code or reading an email. When this server runs on this machine
 * (any APP_ENV, not a hosted deployment), a `localhost` APP_URL is swapped for
 * this machine's LAN address, since on the phone `localhost` is the phone itself.
 */
export function deviceReachableAppUrl(): string {
  const url = new URL(appUrl());
  if (!process.env.VERCEL && isLocalHost(url.hostname)) {
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((a) => a && a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."));
    if (lan) url.hostname = lan.address;
  }
  return url.origin;
}

/** Absolute link for an email, e.g. `emailLink("/login")`. Works on the reader's device, not just this one. */
export function emailLink(path: string): string {
  return `${deviceReachableAppUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}
