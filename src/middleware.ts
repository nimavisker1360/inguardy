import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { getConfiguredSiteUrl } from "@/lib/deployment-url";
import prisma from "@/lib/prisma";
import { unauthorizedResponse } from "@/lib/server-auth";
import { ensureSubscriptionForUser, subscriptionRequiredResponse } from "@/lib/subscription";
import { subscribedUserWhere } from "@/lib/subscription-policy";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/_next/image") {
    const source = request.nextUrl.searchParams.get("url");
    if (source?.startsWith("/")) {
      try {
        const imagePath = decodeURIComponent(new URL(source, request.url).pathname);
        if (imagePath.startsWith("/journal_screenshots/") || imagePath.startsWith("/api/journal/screenshot-file/") ||
            imagePath.startsWith("/api/dashboard/academy/")) {
          return new NextResponse(null, { status: 404 });
        }
      } catch {
        return new NextResponse(null, { status: 400 });
      }
    }
    return NextResponse.next();
  }

  const isScreenshot = pathname.startsWith("/journal_screenshots/");
  const isAPI = pathname.startsWith("/api/");
  const origin = request.nextUrl.protocol === "https:" ? getConfiguredSiteUrl() : request.url;

  // These recorder endpoints authenticate their own upload tokens and check the owner's plan.
  if (["/api/journal/event", "/api/journal/screenshot", "/api/journal/upload-screenshot"].includes(pathname)) {
    return NextResponse.next();
  }

  const session = await auth.api.getSession({ headers: request.headers });

  if (!session && (isAPI || isScreenshot)) {
    return unauthorizedResponse();
  }

  if (!session) {
    const login = new URL("/login", origin);
    login.searchParams.set("redirect", pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }

  if (pathname === "/dashboard/market-intelligence" || pathname.startsWith("/dashboard/market-intelligence/")) {
    return NextResponse.next();
  }

  const userId = session.user.id;
  const eligible = await prisma.user.findFirst({
    where: { id: userId, ...subscribedUserWhere() },
    select: { id: true },
  });
  if (!eligible && !await ensureSubscriptionForUser(userId)) {
    if (isAPI || isScreenshot) return subscriptionRequiredResponse();
    return NextResponse.redirect(new URL("/premium?reason=subscription-required", origin));
  }

  return NextResponse.next();
}

export const config = {
  runtime: "nodejs",
  matcher: [
    "/_next/image",
    "/dashboard/:path*",
    "/journal/:path*",
    "/economic-calendar/:path*",
    "/journal_screenshots/:path*",
    "/api/backtest/:path*",
    "/api/daily-journal/:path*",
    "/api/daily-journals/:path*",
    "/api/dashboard/:path*",
    "/api/downloads/trade-journal-recorder/:path*",
    "/api/economic-calendar/:path*",
    "/api/integrations/:path*",
    "/api/journal/:path*",
    "/api/market-radar/:path*",
    "/api/pre-trade-check/:path*",
    "/api/price-alerts/:path*",
    "/api/prop-firms/:path*",
    "/api/reports/:path*",
    "/api/risk-guardian/:path*",
    "/api/tags/:path*",
    "/api/trades/:path*",
    "/api/trade-screenshots/:path*",
    "/api/trading-accounts/:path*",
  ],
};
