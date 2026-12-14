import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/shared/auth/session-cookie";

/**
 * Optimistic redirect only: without a session cookie there is no point in
 * rendering a staff page, so go straight to /login. The cookie is NOT verified
 * here (no database access in the proxy); pages and Route Handlers verify the
 * session and role through the DAL. This is not a security boundary (T2).
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/admin/:path*", "/pos/:path*", "/cuenta/:path*"],
};
