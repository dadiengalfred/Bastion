import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { clearFailures, isLocked, recordFailure } from "@/lib/rate-limit";
import { safeNext } from "@/lib/redirects";
import { clientIp, sameOrigin } from "@/lib/request";
import {
  createSession,
  MFA_COOKIE,
  mfaCookieOptions,
  readMfaTicket,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/session";
import { findUserById, verifySecondFactor } from "@/lib/users";

const bodySchema = z.object({ code: z.string().max(400), next: z.string().max(2000).optional() });

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  const ip = clientIp(request);
  const userId = readMfaTicket(request.cookies.get(MFA_COOKIE)?.value);
  if (userId === null) {
    return NextResponse.json({ error: "That took too long. Sign in again.", restart: true }, { status: 401 });
  }
  // Locked per account as well as per address, so spreading guesses across IPs doesn't help.
  const accountKey = `mfa:${userId}`;
  if (isLocked(ip) || isLocked(accountKey)) {
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const user = findUserById(userId);
  const method = user && !user.disabled ? verifySecondFactor(user.id, parsed.data.code) : null;
  if (!user || !method) {
    recordFailure(ip);
    recordFailure(accountKey);
    audit({ actor: user, ip, action: "auth.mfa_failed", ok: false });
    return NextResponse.json({ error: "That code didn't work" }, { status: 401 });
  }

  clearFailures(ip);
  clearFailures(accountKey);
  audit({ actor: user, ip, action: method === "recovery" ? "auth.recovery_used" : "auth.login", detail: { mfa: method } });
  const res = NextResponse.json({ next: safeNext(parsed.data.next) });
  res.cookies.set(MFA_COOKIE, "", mfaCookieOptions(0));
  res.cookies.set(SESSION_COOKIE, createSession(user.id, ip, request.headers.get("user-agent") ?? ""), sessionCookieOptions());
  return res;
}
