import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * OPTIMISTIC redirect only (cookie presence). Real authorization happens in
 * every page, Server Action and Route Handler via requireSession /
 * requireOrgContext. Never rely on this file for security.
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    const url = new URL("/sign-in", request.url);
    const next = request.nextUrl.pathname + request.nextUrl.search;
    if (next !== "/dashboard") url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/settings/:path*", "/properties/:path*", "/units/:path*", "/team/:path*", "/renters/:path*", "/tenancies/:path*", "/invoices/:path*", "/payments/:path*", "/receipts/:path*", "/maintenance/:path*", "/expenses/:path*", "/notifications/:path*", "/reports/:path*", "/admin/:path*", "/portal/:path*", "/onboarding/:path*", "/select-organization/:path*"],
};
