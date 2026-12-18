import { NextResponse, type NextRequest } from "next/server";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session-token";

// First gate only: every page and route handler checks the session again.
export function proxy(request: NextRequest) {
  const session = readSessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  return NextResponse.redirect(login);
}

export const config = {
  // api/engine/tls-ask is Caddy's certificate check on loopback; the route refuses proxied requests.
  // api/engine/hooks/ takes signed webhooks from GitHub; the engine checks the signature.
  // api/engine/uploads streams large backup files: passing the proxy would buffer them in memory
  // (and cut them at 10 MB). It checks the session itself, as every route does.
  matcher: ["/((?!login|api/auth/|api/engine/tls-ask|api/engine/uploads|api/engine/hooks/|_next/|favicon.ico|logo.svg).*)"],
};
