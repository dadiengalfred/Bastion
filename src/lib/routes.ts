import "server-only";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./cli";
import { caddySite, type Redirect } from "./caddy";
import { HOSTNAME_RULE } from "./domaincore";
import { env } from "./env";

/** Names that belong to the panel or the existing sites and can never be given to an app. */
export const RESERVED_NAMES = new Set(["panel", "bastion", "studio", "api", "admin", "keel", "stratum", "www", "mail"]);

export { HOSTNAME_RULE };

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

export type { Redirect };

const siteConfig = (hosts: string[], hostPort: number, panelAuth: boolean, redirects: Redirect[] = []) =>
  caddySite(hosts, hostPort, { panelUpstream: panelAuth ? env().BASTION_PANEL_UPSTREAM : null, redirects });

async function reloadCaddy(): Promise<{ ok: boolean; error: string }> {
  const r = await run("caddy", ["reload", "--config", env().CADDY_CONFIG, "--adapter", "caddyfile"], { timeoutMs: 60_000 });
  return { ok: r.code === 0, error: (r.stderr || r.stdout).trim().split("\n").slice(-3).join(" ") };
}

/**
 * Points a domain at a local port and reloads Caddy, which fetches the HTTPS certificate.
 * Reloads are graceful, and a rejected config leaves the running one untouched, so a bad file is
 * put back the way it was and no other site notices.
 */
export async function routeSite(
  key: string,
  domain: string | string[],
  hostPort: number,
  opts: { panelAuth: boolean; redirects?: Redirect[] },
): Promise<void> {
  const hosts = Array.isArray(domain) ? domain : [domain];
  const redirects = opts.redirects ?? [];
  for (const h of [...hosts, ...redirects.flatMap((r) => [r.from, r.to])]) {
    if (!HOSTNAME_RULE.test(h)) throw new Error(`Refusing to route ${h}`);
  }
  if (hosts.length === 0) throw new Error("Nothing to route");
  const file = siteFile(key);
  const previous = existsSync(file) ? readFileSync(file, "utf8") : null;
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, siteConfig(hosts, hostPort, opts.panelAuth, redirects), { mode: 0o640 });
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

/** Hosts an app answers on (the built-in address first), plus redirects into them. */
export type AppRoutes = { name: string; hosts: string[]; redirects: Redirect[] };

export async function routeApp(routes: AppRoutes, hostPort: number): Promise<RouteResult> {
  const primary = routes.hosts[0] ?? null;
  if (!env().BASTION_PROXY_DIR || !primary) return { routed: false, url: `http://127.0.0.1:${hostPort}` };
  for (const h of [...routes.hosts, ...routes.redirects.map((r) => r.from)]) {
    if (isReservedHost(h)) throw new Error(`Refusing to route ${h}`);
  }
  await routeSite(routes.name, routes.hosts, hostPort, { panelAuth: false, redirects: routes.redirects });
  return { routed: true, url: `https://${primary}` };
}

export const unrouteApp = (name: string) => unrouteSite(name);
