import "server-only";
import { z } from "zod";
import { db } from "./db";

export type AuditInput = {
  actor: { id: number; username: string } | null;
  ip: string;
  action: string;
  target?: string | null;
  detail?: Record<string, unknown>;
  ok?: boolean;
};

/** Appends to the audit log. Never throws: a full disk must not block sign-in or recovery. */
export function audit(entry: AuditInput): void {
  try {
    db()
      .prepare(
        `INSERT INTO audit (at, user_id, username, ip, action, target, detail, ok) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        Date.now(),
        entry.actor?.id ?? null,
        entry.actor?.username ?? null,
        entry.ip,
        entry.action,
        entry.target ?? null,
        entry.detail ? JSON.stringify(entry.detail) : null,
        entry.ok === false ? 0 : 1,
      );
  } catch (error) {
    console.error("audit write failed", error);
  }
  // Loaded lazily: alerts pull in mail and apps, which themselves write to the audit log.
  void import("./alerts").then((m) => m.onAudit(entry)).catch((error: unknown) => console.error("alert hook failed", error));
}

const AuditRow = z.object({
  id: z.number(),
  at: z.number(),
  user_id: z.number().nullable(),
  username: z.string().nullable(),
  ip: z.string(),
  action: z.string(),
  target: z.string().nullable(),
  detail: z.string().nullable(),
  ok: z.number(),
});

export type AuditEvent = {
  id: number;
  at: number;
  username: string | null;
  ip: string;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  ok: boolean;
};

function parseDetail(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function listAudit(opts: { limit?: number; before?: number; action?: string; failedOnly?: boolean } = {}) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (opts.before) {
    where.push("id < ?");
    params.push(opts.before);
  }
  if (opts.action) {
    where.push("action LIKE ?");
    params.push(`${opts.action}%`);
  }
  if (opts.failedOnly) where.push("ok = 0");
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const sql = `SELECT * FROM audit ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`;
  return db()
    .prepare(sql)
    .all(...params, limit)
    .map((r): AuditEvent => {
      const row = AuditRow.parse(r);
      return {
        id: row.id,
        at: row.at,
        username: row.username,
        ip: row.ip,
        action: row.action,
        target: row.target,
        detail: parseDetail(row.detail),
        ok: row.ok === 1,
      };
    });
}

export function countFailedLogins(sinceMs: number): number {
  const row = db()
    .prepare("SELECT COUNT(*) AS n FROM audit WHERE action LIKE 'auth.%' AND ok = 0 AND at >= ?")
    .get(sinceMs) as { n: number };
  return Number(row.n);
}

/** Plain-language labels for the audit page. Unknown actions fall back to the raw key. */
export const ACTION_LABELS: Record<string, string> = {
  "user.bootstrap": "Owner account created from setup",
  "auth.login": "Signed in",
  "auth.password_failed": "Wrong password",
  "auth.mfa_required": "Password accepted, waiting for 2FA",
  "auth.mfa_failed": "Wrong 2FA code",
  "auth.recovery_used": "Signed in with a recovery code",
  "auth.logout": "Signed out",
  "auth.locked": "Sign-in blocked after too many attempts",
  "account.password_changed": "Changed own password",
  "account.totp_enabled": "Turned on 2FA",
  "account.totp_disabled": "Turned off 2FA",
  "account.recovery_regenerated": "Made new recovery codes",
  "session.revoked": "Signed out a session",
  "user.created": "Created a user",
  "user.role_changed": "Changed a user's role",
  "user.disabled": "Disabled a user",
  "user.enabled": "Enabled a user",
  "user.deleted": "Deleted a user",
  "user.password_reset": "Reset a user's password",
  "user.totp_reset": "Reset a user's 2FA",
  "container.restart": "Restarted a container",
  "container.restart_blocked": "Tried to restart a protected container",
  "protection.changed": "Changed protected services",
  "stepup.failed": "Failed to confirm identity",
  "database.created": "Created a database",
  "database.ready": "Database finished starting",
  "database.start": "Started a database",
  "database.stop": "Stopped a database",
  "database.restart": "Restarted a database",
  "database.query": "Ran a console command on",
  "database.credentials_revealed": "Revealed the password of",
  "database.deleted": "Deleted a database",
  "database.studio_opened": "Opened the studio of",
  "database.studio_closed": "Closed the studio of",
  "app.created": "Created an app",
  "app.updated": "Changed app settings",
  "app.deploy": "Started a deploy of",
  "app.deployed": "Deploy went live:",
  "app.deploy_failed": "Deploy failed:",
  "app.start": "Started an app",
  "app.stop": "Stopped an app",
  "app.restart": "Restarted an app",
  "app.rollback": "Rolled back",
  "app.deleted": "Deleted an app",
  "app.env_updated": "Changed environment variables of",
  "app.env_revealed": "Revealed environment variables of",
};
