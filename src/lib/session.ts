import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { randomToken, sha256, sign } from "./crypto";
import { db } from "./db";
import { env } from "./env";
import { type Action, can } from "./permissions";
import { macEquals, readSessionToken, SESSION_COOKIE } from "./session-token";
import { findUserById, type User } from "./users";

export { readSessionToken, SESSION_COOKIE };

export const MFA_COOKIE = "bastion_mfa";
export const SESSION_TTL_SECONDS = 60 * 60 * 12;
export const MFA_TTL_SECONDS = 5 * 60;
const IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 60 * 1000;

export type Session = { id: string; user: User; createdAt: number; expiresAt: number };

const SessionRow = z.object({
  id: z.string(),
  user_id: z.number(),
  created_at: z.number(),
  expires_at: z.number(),
  last_seen_at: z.number(),
  ip: z.string(),
  user_agent: z.string(),
  revoked_at: z.number().nullable(),
});

/** The database holds only a hash of the session id, so a leaked database can't be replayed. */
export function createSession(userId: number, ip: string, userAgent: string, now = Date.now()): string {
  const id = randomToken();
  db()
    .prepare(
      `INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(sha256(id), userId, now, now + SESSION_TTL_SECONDS * 1000, now, ip, userAgent.slice(0, 300));
  return `${id}.${sign(id, "session")}`;
}

export function loadSession(token: string | undefined, now = Date.now()): Session | null {
  const id = readSessionToken(token);
  if (!id) return null;
  const key = sha256(id);
  const raw = db().prepare("SELECT * FROM sessions WHERE id = ?").get(key);
  if (!raw) return null;
  const row = SessionRow.parse(raw);
  if (row.revoked_at !== null || row.expires_at <= now || now - row.last_seen_at > IDLE_TIMEOUT_MS) return null;
  const user = findUserById(row.user_id);
  if (!user || user.disabled) return null;
  if (now - row.last_seen_at > TOUCH_EVERY_MS) {
    db().prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now, key);
  }
  return { id: key, user, createdAt: row.created_at, expiresAt: row.expires_at };
}

export function revokeSession(id: string, now = Date.now()): void {
  db().prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now, id);
}

export function revokeSessionByToken(token: string | undefined): void {
  const id = readSessionToken(token);
  if (id) revokeSession(sha256(id));
}

/** Signs a user out everywhere, optionally keeping the session they're using. */
export function revokeUserSessions(userId: number, exceptId: string | null = null, now = Date.now()): number {
  const result = db()
    .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ?")
    .run(now, userId, exceptId);
  return Number(result.changes);
}

export type SessionInfo = {
  id: string;
  userId: number;
  username: string;
  createdAt: number;
  lastSeenAt: number;
  ip: string;
  userAgent: string;
};

export function listActiveSessions(userId: number | null, now = Date.now()): SessionInfo[] {
  const params: number[] = [now, now - IDLE_TIMEOUT_MS];
  if (userId !== null) params.push(userId);
  const rows = db()
    .prepare(
      `SELECT s.*, u.username FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.revoked_at IS NULL AND s.expires_at > ? AND s.last_seen_at > ? ${userId === null ? "" : "AND s.user_id = ?"}
       ORDER BY s.last_seen_at DESC`,
    )
    .all(...params);
  return rows.map((r) => {
    const row = SessionRow.extend({ username: z.string() }).parse(r);
    return {
      id: row.id,
      userId: row.user_id,
      username: row.username,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      ip: row.ip,
      userAgent: row.user_agent,
    };
  });
}

export function findSessionOwner(id: string): number | null {
  const row = db().prepare("SELECT user_id FROM sessions WHERE id = ?").get(id) as { user_id: number } | undefined;
  return row?.user_id ?? null;
}

export function sessionCookieOptions(maxAge = SESSION_TTL_SECONDS) {
  const domain = env().PANEL_COOKIE_DOMAIN;
  return {
    httpOnly: true,
    secure: env().PANEL_ORIGIN.startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    ...(domain ? { domain } : {}),
  };
}

/** Cookie for the 2FA step: proves the password was right, for this user, for five minutes. */
export function mfaCookieOptions(maxAge = MFA_TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: env().PANEL_ORIGIN.startsWith("https://"),
    sameSite: "strict" as const,
    path: "/api/auth",
    maxAge,
  };
}

const TicketPayload = z.object({ uid: z.number(), exp: z.number() });

export function createMfaTicket(userId: number, now = Date.now()): string {
  const data = Buffer.from(JSON.stringify({ uid: userId, exp: now + MFA_TTL_SECONDS * 1000 })).toString("base64url");
  return `${data}.${sign(data, "mfa-ticket")}`;
}

export function readMfaTicket(token: string | undefined, now = Date.now()): number | null {
  if (!token) return null;
  const [data, mac] = token.split(".");
  if (!data || !mac || !macEquals(sign(data, "mfa-ticket"), mac)) return null;
  try {
    const payload = TicketPayload.parse(JSON.parse(Buffer.from(data, "base64url").toString("utf8")));
    return payload.exp > now ? payload.uid : null;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return loadSession(store.get(SESSION_COOKIE)?.value);
}

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** For pages: signed in and allowed, or sent back to the overview. */
export async function requirePermission(action: Action): Promise<Session> {
  const session = await requireSession();
  if (!can(session.user.role, action)) redirect("/?denied=1");
  return session;
}
