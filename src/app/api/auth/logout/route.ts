import { NextResponse, type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { clientIp, sameOrigin } from "@/lib/request";
import { loadSession, revokeSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  const session = loadSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (session) {
    revokeSession(session.id);
    audit({ actor: session.user, ip: clientIp(request), action: "auth.logout" });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return res;
}
