import "server-only";
import type { NextRequest } from "next/server";
import { env } from "./env";

// The app listens on loopback only; Caddy overwrites X-Forwarded-For with the
// real peer address, so the first entry is trustworthy here.
export function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

// State-changing requests must come from the panel's own pages.
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return origin === env().PANEL_ORIGIN;
}
