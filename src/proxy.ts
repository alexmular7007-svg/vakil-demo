import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { isCrossSiteRequest, needsCsrfCheck } from "@/lib/csrf";

// 1. CSRF: state-changing /api requests from another site are refused (src/lib/csrf.ts).
// 2. Optimistic gate only: sends visitors without a session cookie to the login page.
//    Real authorization happens in the data access layer (src/lib/auth/dal.ts) on
//    every page, server action and route handler.
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    if (needsCsrfCheck(request.method, pathname)) {
      const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
      if (isCrossSiteRequest(request.headers, host)) {
        return NextResponse.json({ error: "Cross-site request refused." }, { status: 403, headers: { "Cache-Control": "no-store" } });
      }
    }
    return NextResponse.next();
  }

  if (!getSessionCookie(request)) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/app/:path*", "/admin/:path*", "/api/:path*"],
};
