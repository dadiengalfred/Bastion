import "server-only";
import os from "node:os";
import { ACCOUNT_ACTIONS, type AlertType, SECURITY_ACTIONS, wants } from "./alertcore";
import { deploymentLog } from "./apps";
import type { AuditInput } from "./audit";
import { db } from "./db";
import { type EmailContent, renderEmail } from "./emails";
import { env } from "./env";
import { sendMail, smtpConfig } from "./mail";
import { listUsers, type User } from "./users";

export function serverName(): string {
  try {
    return new URL(env().PANEL_ORIGIN).host;
  } catch {
    return os.hostname();
  }
}

export const panel = (path = "/") => {
  try {
    return new URL(path, env().PANEL_ORIGIN).toString();
  } catch {
    return "";
  }
};

// One alert per user, type and subject at most this often, so a flapping container or a brute
// force run can't flood an inbox (or burn through the provider's sending quota).
const QUIET_MS = 10 * 60_000;
const g = globalThis as unknown as { bastionAlertSent?: Map<string, number> };
const lastSent = (g.bastionAlertSent ??= new Map());

function due(key: string, now = Date.now()): boolean {
  const last = lastSent.get(key);
  if (last && now - last < QUIET_MS) return false;
  lastSent.set(key, now);
  if (lastSent.size > 5000) for (const [k, t] of lastSent) if (now - t > QUIET_MS) lastSent.delete(k);
  return true;
}

function recipients(type: AlertType, only?: number): User[] {
  return listUsers().filter((u) => !u.disabled && u.email && (only === undefined || u.id === only) && wants(u.alerts, u.role, type));
}

/** Sends one alert to everyone who wants it. Never throws: alerts must not break the action. */
export async function alert(type: AlertType, subject: string, content: Omit<EmailContent, "subject">, opts: { only?: number; dedupe?: string } = {}) {
  try {
    if (!smtpConfig()) return;
    const message = renderEmail({ subject: `[Bastion] ${subject}`, ...content }, serverName());
    for (const user of recipients(type, opts.only)) {
      if (!user.email) continue;
      if (!due(`${user.id}:${type}:${opts.dedupe ?? subject}`)) continue;
      await sendMail({ to: user.email, ...message }).catch((error: unknown) => {
        console.error(`alert to ${user.username} failed:`, error instanceof Error ? error.message : error);
      });
    }
  } catch (error) {
    console.error("alert failed", error);
  }
}

function deploymentInfo(id: unknown): { number: number; error: string | null } | null {
  if (typeof id !== "number") return null;
  const r = db().prepare("SELECT number, error FROM deployments WHERE id = ?").get(id) as
    | { number: number; error: string | null }
    | undefined;
  return r ?? null;
}

function logTail(id: unknown, lines = 25): string | undefined {
  if (typeof id !== "number") return undefined;
  try {
    const text = deploymentLog(id).trimEnd().split("\n").slice(-lines).join("\n");
    return text || undefined;
  } catch {
    return undefined;
  }
}

/** True the first time this user has signed in from this IP (and they've signed in before). */
function isNewPlace(userId: number, ip: string): boolean {
  const rows = db()
    .prepare("SELECT ip FROM audit WHERE user_id = ? AND action IN ('auth.login','auth.recovery_used') AND ok = 1 ORDER BY id DESC LIMIT 500")
    .all(userId) as { ip: string }[];
  if (rows.length <= 1) return false;
  return rows.slice(1).every((r) => r.ip !== ip);
}

/** Called after every audit entry. Decides whether anyone should hear about it. */
export async function onAudit(e: AuditInput): Promise<void> {
  if (e.action.startsWith("alert.")) return;
  const when = new Date().toUTCString();
  const who = e.actor?.username ?? "someone";

  if (e.action === "app.deploy_failed" && e.target) {
    const d = deploymentInfo(e.detail?.deployment);
    await alert(
      "deploy_failed",
      `Deploy failed: ${e.target}`,
      {
        heading: `${e.target}: deploy${d ? ` #${d.number}` : ""} failed`,
        intro: `The previous version${d && d.number > 1 ? " is still running" : " was not replaced"}. Started by ${who}.`,
        tone: "bad",
        rows: [
          ["Service", e.target],
          ["Error", (d?.error ?? "See the log").slice(0, 300)],
          ["When", when],
        ],
        code: logTail(e.detail?.deployment),
        button: { label: "Open the deploy log", url: panel(`/services/${encodeURIComponent(e.target)}`) },
      },
      { dedupe: `deploy:${e.target}:${String(e.detail?.deployment)}` },
    );
    return;
  }

  if (e.action === "app.deployed" && e.target) {
    const d = deploymentInfo(e.detail?.deployment);
    await alert(
      "deploy_succeeded",
      `Deployed: ${e.target}`,
      {
        heading: `${e.target} is live${d ? ` (deploy #${d.number})` : ""}`,
        intro: `A new version went live. Started by ${who}.`,
        tone: "good",
        rows: [
          ["Service", e.target],
          ["Commit", typeof e.detail?.commit === "string" ? e.detail.commit.slice(0, 7) : "-"],
          ["When", when],
        ],
        button: { label: "Open the service", url: panel(`/services/${encodeURIComponent(e.target)}`) },
      },
      { dedupe: `deployed:${e.target}:${String(e.detail?.deployment)}` },
    );
    return;
  }

  if ((e.action === "auth.login" || e.action === "auth.recovery_used") && e.actor) {
    if (e.action === "auth.login" && !isNewPlace(e.actor.id, e.ip)) return;
    const recovery = e.action === "auth.recovery_used";
    await alert(
      "account",
      recovery ? "Recovery code used on your account" : "New sign-in to your account",
      {
        heading: recovery ? "A recovery code was used to sign in" : "New sign-in from an IP we haven't seen",
        intro: `${e.actor.username} signed in to the panel. If this was you, there's nothing to do. If not, change your password and sign out all sessions now.`,
        tone: recovery ? "bad" : "warn",
        rows: [
          ["Account", e.actor.username],
          ["IP address", e.ip],
          ["When", when],
        ],
        button: { label: "Review your sessions", url: panel("/account") },
      },
      { only: e.actor.id, dedupe: `${e.action}:${e.ip}` },
    );
    return;
  }

  const accountText = ACCOUNT_ACTIONS[e.action];
  if (accountText && e.actor) {
    await alert(
      "account",
      accountText,
      {
        heading: accountText,
        intro: "If this was you, there's nothing to do. If not, someone has access to your account: change your password and sign out all sessions now.",
        tone: e.action === "account.totp_enabled" ? "good" : "warn",
        rows: [
          ["Account", e.actor.username],
          ["IP address", e.ip],
          ["When", when],
        ],
        button: { label: "Open your account", url: panel("/account") },
      },
      { only: e.actor.id },
    );
    // Turning 2FA off is also a server-wide security event.
    if (e.action !== "account.totp_disabled") return;
  }

  const securityText = SECURITY_ACTIONS[e.action] ?? (e.action === "account.totp_disabled" ? "A user turned off 2FA" : undefined);
  if (securityText) {
    await alert("security", securityText, {
      heading: securityText,
      intro: `Done by ${who}${e.target ? ` on ${e.target}` : ""}. Every action is in the audit log.`,
      tone: e.action === "auth.locked" ? "bad" : "warn",
      rows: [
        ["By", who],
        ...(e.target ? ([["Target", e.target]] as [string, string][]) : []),
        ["IP address", e.ip],
        ["When", when],
      ],
      button: { label: "Open the audit log", url: panel("/security/audit") },
    }, { dedupe: `${e.action}:${e.target ?? ""}` });
  }
}
