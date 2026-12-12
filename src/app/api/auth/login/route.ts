import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { verifyPassword } from "@/lib/password";
import { clearFailures, isLocked, recordFailure } from "@/lib/rate-limit";
import { safeNext } from "@/lib/redirects";
import { clientIp, sameOrigin } from "@/lib/request";
import {
  createMfaTicket,
  createSession,
  MFA_COOKIE,
  mfaCookieOptions,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/session";
import { findCredentials } from "@/lib/users";

const bodySchema = z.object({
  username: z.string().max(200),
  password: z.string().max(1000),
  next: z.string().max(2000).optional(),
});

// Compared against when the username doesn't exist, so a wrong username costs the same time as
// a wrong password and can't be used to discover which accounts exist.
const DUMMY_HASH =
  "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Bad origin" }, { status: 403 });

  const ip = clientIp(request);
  if (isLocked(ip)) {
    audit({ actor: null, ip, action: "auth.locked", ok: false });
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const { username, password, next } = parsed.data;
  const found = findCredentials(username.trim());
  const passOk = await verifyPassword(password, found?.passwordHash ?? DUMMY_HASH);
  if (!found || !passOk || found.user.disabled) {
    recordFailure(ip);
    audit({ actor: found?.user ?? null, ip, action: "auth.password_failed", target: username.slice(0, 64), ok: false });
    return NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
  }

  const { user } = found;
  if (user.totpEnabled) {
    audit({ actor: user, ip, action: "auth.mfa_required" });
    const res = NextResponse.json({ mfa: true });
    res.cookies.set(MFA_COOKIE, createMfaTicket(user.id), mfaCookieOptions());
    return res;
  }

  clearFailures(ip);
  audit({ actor: user, ip, action: "auth.login" });
  // Without 2FA, every sign-in first offers the setup screen; it can be skipped, but not missed.
  const res = NextResponse.json({ next: `/setup-2fa?next=${encodeURIComponent(safeNext(next))}` });
  res.cookies.set(SESSION_COOKIE, createSession(user.id, ip, request.headers.get("user-agent") ?? ""), sessionCookieOptions());
  return res;
}
