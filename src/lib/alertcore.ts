// Which email alerts exist, who may get each, and how one user's choices are stored. Pure.
import { z } from "zod";
import { can, type Role } from "./permissions.ts";

export const ALERT_TYPES = {
  account: {
    label: "My account",
    description: "A sign-in to your account from a new IP, a recovery code used, your password or 2FA changed.",
    defaultOn: true,
    allowed: (_role: Role) => true,
  },
  deploy_failed: {
    label: "Failed deploys",
    description: "A deploy failed, with the end of its log.",
    defaultOn: true,
    allowed: (role: Role) => can(role, "services:operate"),
  },
  deploy_succeeded: {
    label: "Successful deploys",
    description: "A new version went live.",
    defaultOn: false,
    allowed: (role: Role) => can(role, "services:operate"),
  },
  service_down: {
    label: "Something stopped",
    description: "A database or service stopped or became unhealthy for over a minute, and when it recovers.",
    defaultOn: true,
    allowed: (role: Role) => can(role, "services:operate"),
  },
  security: {
    label: "Server security",
    description: "Users added, removed or promoted, accounts locked after failed sign-ins, protections or email settings changed.",
    defaultOn: true,
    allowed: (role: Role) => can(role, "audit:read"),
  },
} as const;

export type AlertType = keyof typeof ALERT_TYPES;
export const ALERT_KEYS = Object.keys(ALERT_TYPES) as AlertType[];

export const AlertPrefs = z.partialRecord(z.enum(ALERT_KEYS as [AlertType, ...AlertType[]]), z.boolean());
export type AlertPrefs = z.infer<typeof AlertPrefs>;

export function parsePrefs(raw: string | null): AlertPrefs {
  if (!raw) return {};
  try {
    const parsed = AlertPrefs.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function wants(prefs: AlertPrefs, role: Role, type: AlertType): boolean {
  const def = ALERT_TYPES[type];
  if (!def.allowed(role)) return false;
  return prefs[type] ?? def.defaultOn;
}

/** Audit actions that count as server security events, with how each reads in an email. */
export const SECURITY_ACTIONS: Record<string, string> = {
  "user.created": "A new panel user was created",
  "user.deleted": "A panel user was deleted",
  "user.role_changed": "A user's role was changed",
  "user.totp_reset": "A user's 2FA was reset by an admin",
  "user.password_reset": "A user's password was reset",
  "auth.locked": "Sign-ins were locked after repeated failures",
  "protection.changed": "Protected services were changed",
  "mail.settings_changed": "The server's email settings were changed",
  "mail.settings_removed": "The server's email settings were removed",
};

/** Audit actions about the actor's own account, worth telling them about. */
export const ACCOUNT_ACTIONS: Record<string, string> = {
  "auth.recovery_used": "A recovery code was used to sign in to your account",
  "account.password_changed": "Your password was changed",
  "account.totp_disabled": "Two-factor authentication was turned off on your account",
  "account.totp_enabled": "Two-factor authentication was turned on for your account",
  "account.recovery_regenerated": "New recovery codes were made for your account",
  "account.email_changed": "The alert email on your account was changed",
};
