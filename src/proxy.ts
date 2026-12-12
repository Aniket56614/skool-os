import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { canAccessRoute, isPublicPath } from "@/lib/route-access";
import { buildContentSecurityPolicy, createNonce } from "@/lib/csp";

/**
 * Lets a page request through with a fresh CSP nonce. Next.js reads the nonce
 * from the request's CSP header and stamps it on its scripts.
 */
function nextWithCsp(request: NextRequest) {
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

/**
 * First line of defence: verifies the session JWT and applies the role guard
 * from `route-access.ts`. It deliberately doesn't touch the database — the
 * authoritative checks (deactivation, revoked credentials, fresh role) run in
 * `requireUser`/`requirePermission` on every page and in `assertPermission`
 * on every Server Action. API routes authorize themselves via `authorizeRoute`.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.includes(".") // static assets
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (isPublicPath(pathname)) {
    if (session && (pathname === "/login" || pathname === "/")) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    return nextWithCsp(request);
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") loginUrl.searchParams.set("next", `${pathname}${search}`);
    const response = NextResponse.redirect(loginUrl);
    // Drop a tampered/expired cookie so it isn't re-sent on every request.
    if (token) response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  if (!canAccessRoute(session.role, pathname)) {
    return NextResponse.redirect(new URL("/dashboard?error=forbidden", request.url));
  }

  return nextWithCsp(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
