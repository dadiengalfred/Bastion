import "server-only";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./cli";
import { env } from "./env";

/** Names that belong to the panel or the existing sites and can never be given to an app. */
export const RESERVED_NAMES = new Set(["panel", "studio", "api", "admin", "keel", "stratum", "www", "mail"]);

// Plain DNS names only, so nothing typed here can inject Caddyfile syntax.
export const HOSTNAME_RULE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function defaultDomain(name: string): string | null {
  const base = env().BASTION_APPS_DOMAIN;
  return base ? `${name}.${base}` : null;
}

/** Hostnames the panel and existing sites already answer on; an app may never take one. */
export function isReservedHost(host: string): boolean {
  const base = env().BASTION_APPS_DOMAIN;
  const panel = new URL(env().PANEL_ORIGIN).hostname;
  if (host === panel || host === base) return true;
  if (base && host.endsWith(`.${base}`)) {
    const sub = host.slice(0, -base.length - 1);
    return RESERVED_NAMES.has(sub) || sub.startsWith("studio-");
  }
  return false;
}

export type RouteResult = { routed: boolean; url: string | null };

const siteFile = (key: string) => join(env().BASTION_PROXY_DIR, `${key}.caddy`);

function siteConfig(domain: string, hostPort: number, panelAuth: boolean): string {
  return [
    "# Managed by Bastion. Changes here are overwritten on the next deploy.",
    `${domain} {`,
    "\tencode zstd gzip",
    '\theader Strict-Transport-Security "max-age=31536000"',
    "\theader -Server",
    // Database studios: every request must carry a live panel session with studio access.
    ...(panelAuth
      ? [
          `\tforward_auth ${env().BASTION_PANEL_UPSTREAM} {`,
          "\t\turi /api/auth/verify",
          "\t}",
          // The studio never needs the panel's own session cookie, so it never sees it.
          `\treverse_proxy 127.0.0.1:${hostPort} {`,
          '\t\theader_up Cookie "bastion_(session|mfa)=[^;]*;?\\s*" ""',
          "\t}",
        ]
      : [`\treverse_proxy 127.0.0.1:${hostPort}`]),
    "}",
    "",
  ].join("\n");
}

async function reloadCaddy(): Promise<{ ok: boolean; error: string }> {
  const r = await run("caddy", ["reload", "--config", env().CADDY_CONFIG, "--adapter", "caddyfile"], { timeoutMs: 60_000 });
  return { ok: r.code === 0, error: (r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ") };
}

/**
 * Points a domain at a local port and reloads Caddy, which fetches the HTTPS certificate.
 * Reloads are graceful, and a rejected config leaves the running one untouched, so a bad file is
 * put back the way it was and no other site notices.
 */
export async function routeSite(key: string, domain: string, hostPort: number, opts: { panelAuth: boolean }): Promise<void> {
  if (!HOSTNAME_RULE.test(domain)) throw new Error(`Refusing to route ${domain}`);
  const file = siteFile(key);
  const previous = existsSync(file) ? readFileSync(file, "utf8") : null;
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, siteConfig(domain, hostPort, opts.panelAuth), { mode: 0o640 });
  renameSync(tmp, file);
  const reload = await reloadCaddy();
  if (!reload.ok) {
    if (previous === null) rmSync(file, { force: true });
    else writeFileSync(file, previous, { mode: 0o640 });
    throw new Error(`Caddy refused the new route, so nothing was changed: ${reload.error}`);
  }
}

export async function unrouteSite(key: string): Promise<void> {
  if (!env().BASTION_PROXY_DIR) return;
  const file = siteFile(key);
  if (!existsSync(file)) return;
  rmSync(file, { force: true });
  await reloadCaddy();
}

export async function routeApp(app: { name: string; domain: string | null }, hostPort: number): Promise<RouteResult> {
  if (!env().BASTION_PROXY_DIR || !app.domain) return { routed: false, url: `http://127.0.0.1:${hostPort}` };
  if (isReservedHost(app.domain)) throw new Error(`Refusing to route ${app.domain}`);
  await routeSite(app.name, app.domain, hostPort, { panelAuth: false });
  return { routed: true, url: `https://${app.domain}` };
}

export const unrouteApp = (name: string) => unrouteSite(name);
