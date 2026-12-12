import "server-only";
import { countFailedLogins } from "./audit";
import { env } from "./env";
import { can } from "./permissions";
import { protectedProjects } from "./settings";
import { listUsers, type User } from "./users";

export type Check = {
  id: string;
  title: string;
  ok: boolean;
  severity: "high" | "medium" | "low";
  detail: string;
  fixHref?: string;
};

const WEIGHT = { high: 3, medium: 2, low: 1 } as const;
const PASSWORD_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * A checklist of things that make this panel harder to break into, scored by weight. Each check
 * reads live state, so the score moves the moment something is fixed.
 */
export function securityPosture(viewer: User, now = Date.now()) {
  const users = listUsers().filter((u) => !u.disabled);
  const privileged = users.filter((u) => can(u.role, "users:manage"));
  const privilegedWithout2fa = privileged.filter((u) => !u.totpEnabled);
  const defaultNames = users.filter((u) => ["admin", "root", "administrator", "user", "test"].includes(u.username.toLowerCase()));
  const failed24h = countFailedLogins(now - 24 * 60 * 60 * 1000);
  const locked = protectedProjects();

  const checks: Check[] = [
    {
      id: "own-2fa",
      title: "Your account uses 2FA",
      ok: viewer.totpEnabled,
      severity: "high",
      detail: viewer.totpEnabled
        ? "A stolen password alone can't get into your account."
        : "Anyone with your password can sign in. Turn on 2FA with an authenticator app.",
      fixHref: "/account",
    },
    {
      id: "admins-2fa",
      title: "Every owner and admin uses 2FA",
      ok: privilegedWithout2fa.length === 0,
      severity: "high",
      detail:
        privilegedWithout2fa.length === 0
          ? "All accounts that can manage users have a second factor."
          : `Without 2FA: ${privilegedWithout2fa.map((u) => u.username).join(", ")}.`,
      fixHref: "/security/users",
    },
    {
      id: "default-names",
      title: "No guessable usernames",
      ok: defaultNames.length === 0,
      severity: "medium",
      detail:
        defaultNames.length === 0
          ? "Bots try names like admin and root first; none exist here."
          : `Rename or remove: ${defaultNames.map((u) => u.username).join(", ")}.`,
      fixHref: "/security/users",
    },
    {
      id: "https",
      title: "Panel is served over HTTPS",
      ok: env().PANEL_ORIGIN.startsWith("https://"),
      severity: "high",
      detail: env().PANEL_ORIGIN.startsWith("https://")
        ? "Passwords and session cookies are encrypted in transit."
        : "The panel origin is plain HTTP, so cookies can be read on the network.",
    },
    {
      id: "protected",
      title: "Critical services are protected",
      ok: locked.length > 0,
      severity: "medium",
      detail:
        locked.length > 0
          ? `The panel won't restart: ${locked.join(", ")}.`
          : "Nothing is protected; any operator can restart the database.",
      fixHref: "/security#protection",
    },
    {
      id: "brute-force",
      title: "No sign-in attack in the last 24 hours",
      ok: failed24h < 20,
      severity: "low",
      detail:
        failed24h < 20
          ? `${failed24h} failed sign-in attempts in 24 hours.`
          : `${failed24h} failed attempts in 24 hours. Repeat offenders are blocked for 15 minutes each.`,
      fixHref: "/security/audit?failed=1",
    },
    {
      id: "password-age",
      title: "Your password is less than a year old",
      ok: now - viewer.passwordChangedAt < PASSWORD_MAX_AGE_MS,
      severity: "low",
      detail: "Old passwords are more likely to have leaked somewhere.",
      fixHref: "/account",
    },
  ];

  const total = checks.reduce((sum, c) => sum + WEIGHT[c.severity], 0);
  const earned = checks.reduce((sum, c) => sum + (c.ok ? WEIGHT[c.severity] : 0), 0);
  const score = Math.round((earned / total) * 100);
  const failingHigh = checks.some((c) => !c.ok && c.severity === "high");
  const tone: "good" | "warn" | "bad" = failingHigh ? "bad" : score < 100 ? "warn" : "good";
  return { checks, score, tone };
}
