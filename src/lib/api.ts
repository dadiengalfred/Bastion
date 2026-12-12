import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { audit } from "./audit";
import { verifyPassword } from "./password";
import { type Action, can } from "./permissions";
import { clearFailures, isLocked, recordFailure } from "./rate-limit";
import { clientIp, sameOrigin } from "./request";
import { loadSession, SESSION_COOKIE, type Session } from "./session";
import { passwordHashOf, verifySecondFactor } from "./users";

export type Guarded = { session: Session; ip: string };

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * The one gate every state-changing route goes through: same origin, a live session, and the
 * permission for `action`. Returns a response to send back when any of these fails.
 */
export function guard(request: NextRequest, action: Action): Guarded | NextResponse {
  if (request.method !== "GET" && !sameOrigin(request)) return jsonError("Bad origin", 403);
  const session = loadSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) return jsonError("Not signed in", 401);
  if (!can(session.user.role, action)) return jsonError("Your role can't do this", 403);
  return { session, ip: clientIp(request) };
}

export async function parseBody<T extends z.ZodType>(request: NextRequest, schema: T) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return { error: jsonError(parsed.error.issues[0]?.message ?? "Invalid request", 400) } as const;
  }
  return { data: parsed.data as z.infer<T> } as const;
}

/**
 * Re-confirms who is at the keyboard before a sensitive change: the password, plus a 2FA code
 * when 2FA is on. A stolen session cookie alone can't add users or drop protections.
 */
export async function stepUp(
  g: Guarded,
  password: string | undefined,
  code: string | undefined,
): Promise<NextResponse | null> {
  const key = `stepup:${g.session.user.id}`;
  if (isLocked(key)) return jsonError("Too many attempts. Try again in 15 minutes.", 429);
  const hash = passwordHashOf(g.session.user.id);
  const passwordOk = !!password && !!hash && (await verifyPassword(password, hash));
  let codeOk = true;
  if (passwordOk && g.session.user.totpEnabled) {
    codeOk = !!code && verifySecondFactor(g.session.user.id, code) !== null;
  }
  if (!passwordOk || !codeOk) {
    recordFailure(key);
    audit({ actor: g.session.user, ip: g.ip, action: "stepup.failed", ok: false });
    return jsonError(passwordOk ? "Wrong 2FA code" : "Wrong password", 403);
  }
  clearFailures(key);
  return null;
}
