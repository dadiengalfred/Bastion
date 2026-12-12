import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { can } from "@/lib/permissions";
import { loadSession, SESSION_COOKIE } from "@/lib/session";

// Caddy's forward_auth calls this before proxying to Studio. A 2xx lets the request through;
// anything else is returned to the browser as-is. Studio is full database access, so it needs a
// live (not revoked) session and a role allowed to open it.
export async function GET(request: NextRequest) {
  const session = loadSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (session && can(session.user.role, "studio:open")) return new NextResponse(null, { status: 204 });
  if (session) return new NextResponse("Your role can't open Studio.", { status: 403 });

  const host = request.headers.get("x-forwarded-host");
  const uri = request.headers.get("x-forwarded-uri") ?? "/";
  const login = new URL("/login", env().PANEL_ORIGIN);
  if (host) login.searchParams.set("next", `https://${host}${uri}`);
  return NextResponse.redirect(login, 302);
}
