import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const REASONS = new Set(["inactive", "expired"]);

/**
 * Clears a session the guard rejected and sends the user to /login.
 * Server Components can't modify cookies, so `requireUser` redirects here.
 */
export async function GET(request: NextRequest) {
  const reason = request.nextUrl.searchParams.get("reason");
  const loginUrl = new URL("/login", request.url);
  if (reason && REASONS.has(reason)) loginUrl.searchParams.set("error", reason);

  const response = NextResponse.redirect(loginUrl);
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
