/**
 * CSRF check for cookie-authenticated API route handlers (used by src/proxy.ts).
 *
 * Server actions get Next's built-in Origin check and /api/auth gets Better Auth's; plain
 * route handlers get neither. Session cookies are SameSite=Lax, which already stops most
 * cross-site POSTs; this is the second layer. A state-changing request is refused when the
 * browser says it came from another site (Origin host differs, or Sec-Fetch-Site is
 * cross-site). Requests with neither header come from non-browser clients, which cannot
 * ride a victim's cookies, so they pass.
 *
 * Edge-safe: no Node imports.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Endpoints called server-to-server and authenticated by signature or bearer secret. */
const EXEMPT_PREFIXES = ["/api/auth/", "/api/webhooks/", "/api/esign/webhook", "/api/cron/"];

export function needsCsrfCheck(method: string, pathname: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  if (!pathname.startsWith("/api/")) return false;
  return !EXEMPT_PREFIXES.some((p) => pathname === p.replace(/\/$/, "") || pathname.startsWith(p));
}

export function isCrossSiteRequest(headers: Headers, expectedHost: string): boolean {
  const origin = headers.get("origin");
  if (origin) {
    if (origin === "null") return true;
    try {
      return new URL(origin).host.toLowerCase() !== expectedHost.toLowerCase();
    } catch {
      return true;
    }
  }
  return headers.get("sec-fetch-site") === "cross-site";
}
