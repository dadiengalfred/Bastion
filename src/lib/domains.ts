import "server-only";
import { Resolver } from "node:dns/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import tls from "node:tls";
import { type App, currentDeployment, findAppById } from "./apps";
import { domainParts, type DnsAnswer, judgeDns, MAX_DOMAINS_PER_APP, recommendedRecords } from "./domaincore";
import { db } from "./db";
import { appRoutes, type Domain, findDomain, listDomains } from "./domainstore";
import { env } from "./env";
import { defaultDomain, isReservedHost, routeApp } from "./routes";

// Public resolvers, not the server's own: they see what visitors (and Let's Encrypt) see, and
// skip any local cache that still holds the old answer.
function resolver(): Resolver {
  const r = new Resolver({ timeout: 4000, tries: 2 });
  r.setServers(["1.1.1.1", "8.8.8.8"]);
  return r;
}

async function quiet<T>(p: Promise<T[]>): Promise<T[]> {
  try {
    return await p;
  } catch {
    return [];
  }
}

export async function lookup(hostname: string): Promise<DnsAnswer> {
  const r = resolver();
  const [a, aaaa, cname] = await Promise.all([quiet(r.resolve4(hostname)), quiet(r.resolve6(hostname)), quiet(r.resolveCname(hostname))]);
  return { a: [...new Set(a)].sort(), aaaa: [...new Set(aaaa)].sort(), cname: cname[0] ?? null };
}

export type ServerAddresses = { ipv4: string[]; ipv6: string[]; cnameTarget: string | null };

const g = globalThis as unknown as { bastionServerAddr?: { at: number; value: ServerAddresses } };

/** Where custom domains should point. Cached: it only changes if the server moves. */
export async function serverAddresses(): Promise<ServerAddresses> {
  const cached = g.bastionServerAddr;
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.value;
  const fixed = env()
    .BASTION_PUBLIC_IP.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const panelHost = new URL(env().PANEL_ORIGIN).hostname;
  const local = panelHost === "localhost" || panelHost.endsWith(".localhost") || panelHost === "127.0.0.1";
  const answer = local ? { a: [], aaaa: [], cname: null } : await lookup(panelHost);
  const base = env().BASTION_APPS_DOMAIN;
  const value: ServerAddresses = {
    ipv4: fixed.length ? fixed : answer.a,
    ipv6: answer.aaaa,
    // The apps base domain already resolves here, so a CNAME to it follows the server if its IP changes.
    cnameTarget: base || null,
  };
  g.bastionServerAddr = { at: Date.now(), value };
  return value;
}

/** True once Caddy serves a publicly trusted certificate for the hostname. */
export async function httpsReady(hostname: string): Promise<boolean> {
  if (!env().BASTION_PROXY_DIR) return false;
  return new Promise((resolve) => {
    const socket = tls.connect({ host: "127.0.0.1", port: 443, servername: hostname, rejectUnauthorized: true, timeout: 5000 }, () => {
      resolve(socket.authorized);
      socket.end();
    });
    socket.on("error", () => resolve(false));
    socket.on("timeout", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/** Rewrites the app's Caddy routes if it's live. Domains of an app that isn't running wait for its deploy. */
export async function syncRoutes(app: App): Promise<void> {
  const live = currentDeployment(app);
  if (!live?.hostPort) return;
  await routeApp(appRoutes(app), live.hostPort);
}

/** Checks one domain's DNS and HTTPS, saves the result and reports whether routing must change. */
async function check(d: Domain, server: ServerAddresses): Promise<{ routeChanged: boolean }> {
  const answer = await lookup(d.hostname);
  const verdict = server.ipv4.length
    ? judgeDns(answer, server)
    : { ok: false as const, state: "pending" as const, message: "This server's public IP isn't known yet, so DNS can't be checked." };
  const now = Date.now();
  const firstTime = verdict.ok && d.verifiedAt === null;
  const https = d.verifiedAt !== null || firstTime ? await httpsReady(d.hostname) : false;
  db()
    .prepare("UPDATE domains SET status = ?, message = ?, checked_at = ?, verified_at = COALESCE(verified_at, ?), https = ? WHERE id = ?")
    .run(verdict.ok ? "valid" : verdict.state, verdict.message, now, verdict.ok ? now : null, https ? 1 : 0, d.id);
  return { routeChanged: firstTime };
}

/** Re-checks domains of one app that aren't fully working yet (or all of them with `all`). */
export async function checkApp(app: App, opts: { all?: boolean } = {}): Promise<Domain[]> {
  const server = await serverAddresses();
  const startedAt = Date.now();
  let reroute = false;
  for (const d of listDomains(app.id)) {
    if (!opts.all && d.status === "valid" && d.https) continue;
    const r = await check(d, server);
    reroute ||= r.routeChanged;
  }
  if (reroute) {
    try {
      await syncRoutes(app);
    } catch (error) {
      // Caddy refused the new set of sites: take the newly verified domains back out, so this app's
      // next deploy doesn't fail on them. The running config was never changed.
      const why = error instanceof Error ? error.message : String(error);
      db()
        .prepare(
          "UPDATE domains SET verified_at = NULL, https = 0, status = 'misconfigured', message = ? WHERE app_id = ? AND verified_at >= ?",
        )
        .run(`DNS is right, but the web server refused this domain. ${why}`.slice(0, 500), app.id, startedAt);
      return listDomains(app.id);
    }
    // Caddy usually has the certificate within seconds of the reload.
    await new Promise((r) => setTimeout(r, 4000));
    for (const d of listDomains(app.id)) {
      if (d.verifiedAt !== null && !d.https && (await httpsReady(d.hostname))) {
        db().prepare("UPDATE domains SET https = 1 WHERE id = ?").run(d.id);
      }
    }
  }
  return listDomains(app.id);
}

const RECHECK_VALID_MS = 6 * 60 * 60_000;
const GIVE_UP_MS = 7 * 24 * 60 * 60_000;

/** Called by the minute-by-minute watch: settles new domains without anyone keeping the page open. */
export async function checkAllDomains(now = Date.now()): Promise<void> {
  const rows = db().prepare("SELECT DISTINCT app_id FROM domains").all() as { app_id: number }[];
  for (const { app_id } of rows) {
    const app = findAppById(app_id);
    if (!app) continue;
    const due = listDomains(app.id).some((d) => {
      if (d.status !== "valid") return now - d.createdAt < GIVE_UP_MS || now - (d.checkedAt ?? 0) > RECHECK_VALID_MS;
      if (!d.https) return true;
      return now - (d.checkedAt ?? 0) > RECHECK_VALID_MS;
    });
    if (due) await checkApp(app, { all: true }).catch((e: unknown) => console.error(`domain check for ${app.name} failed`, e));
  }
}

/**
 * True if another site on this server (the panel, Supabase, the sites in /etc/caddy/sites) already
 * answers on the hostname. Caddy refuses two sites with one name, so taking it would fail anyway.
 */
export function servedElsewhere(hostname: string): boolean {
  const main = env().CADDY_CONFIG;
  const ours = env().BASTION_PROXY_DIR ? resolve(env().BASTION_PROXY_DIR) : null;
  const files = [main];
  try {
    const dir = join(dirname(main), "sites");
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith(".caddy")) files.push(join(dir, f));
  } catch {
    // Unreadable: the Caddy reload check below still catches a clash.
  }
  const escaped = hostname.replace(/[.]/g, "\\.");
  const asSite = new RegExp(`(^|[\\s,])(https?://)?${escaped}(:\\d+)?(?=[\\s,{])`, "m");
  for (const f of files) {
    if (ours && resolve(dirname(f)) === ours) continue;
    try {
      const text = readFileSync(f, "utf8")
        .split("\n")
        .filter((l) => !l.trim().startsWith("#"))
        .join("\n");
      if (asSite.test(text)) return true;
    } catch {
      // Not readable by the panel's user: skip.
    }
  }
  return false;
}

// --- Changes -------------------------------------------------------------------------------------

function takenBy(hostname: string, appId: number): string | null {
  const d = findDomain(hostname);
  if (d && d.appId !== appId) return findAppById(d.appId)?.name ?? "another service";
  if (d) return "this service";
  const owner = db().prepare("SELECT name FROM apps WHERE domain = ?").get(hostname) as { name: string } | undefined;
  return owner ? owner.name : null;
}

function validateNew(app: App, hostname: string): void {
  if (!domainParts(hostname)) throw new Error(`${hostname} doesn't end in a real domain suffix (like .com or .co.uk)`);
  const base = env().BASTION_APPS_DOMAIN;
  if (isReservedHost(hostname) || (base && (hostname === base || hostname.endsWith(`.${base}`)))) {
    throw new Error(`${hostname} belongs to the panel's own addresses`);
  }
  if (hostname === defaultDomain(app.name)) throw new Error(`${hostname} is already this service's built-in address`);
  if (servedElsewhere(hostname)) throw new Error(`${hostname} is already served by another site on this server`);
  const owner = takenBy(hostname, app.id);
  if (owner) throw new Error(owner === "this service" ? `${hostname} is already added` : `${hostname} is already used by ${owner}`);
}

/** Adds a domain (and optionally its www twin, redirecting to it). DNS is checked straight away. */
export async function addDomain(app: App, hostname: string, by: string, opts: { withWww?: boolean } = {}): Promise<string[]> {
  const parts = domainParts(hostname);
  const extra = opts.withWww && parts?.isApex ? `www.${hostname}` : null;
  const wanted = [hostname, ...(extra ? [extra] : [])];
  if (listDomains(app.id).length + wanted.length > MAX_DOMAINS_PER_APP) {
    throw new Error(`A service can have up to ${MAX_DOMAINS_PER_APP} domains`);
  }
  validateNew(app, hostname);
  if (extra && takenBy(extra, app.id) === null) validateNew(app, extra);
  const now = Date.now();
  const insert = db().prepare("INSERT INTO domains (app_id, hostname, redirect_to, created_at, created_by) VALUES (?, ?, ?, ?, ?)");
  insert.run(app.id, hostname, null, now, by);
  const added = [hostname];
  if (extra && takenBy(extra, app.id) === null) {
    insert.run(app.id, extra, hostname, now, by);
    added.push(extra);
  }
  await checkApp(app).catch(() => undefined);
  return added;
}

export async function removeDomain(app: App, hostname: string): Promise<void> {
  const d = findDomain(hostname);
  if (!d || d.appId !== app.id) throw new Error("No such domain on this service");
  db().prepare("DELETE FROM domains WHERE id = ?").run(d.id);
  // Anything redirecting to it would point at nothing: serve it directly instead.
  db().prepare("UPDATE domains SET redirect_to = NULL WHERE app_id = ? AND redirect_to = ?").run(app.id, hostname);
  if (app.domain === hostname) db().prepare("UPDATE apps SET domain = ? WHERE id = ?").run(defaultDomain(app.name), app.id);
  const fresh = findAppById(app.id);
  if (fresh) await syncRoutes(fresh);
}

/** Changes where a domain goes (serve or redirect) and which domain is the primary address. */
export async function updateDomain(app: App, hostname: string, change: { redirectTo?: string | null; primary?: boolean }): Promise<void> {
  if (hostname === defaultDomain(app.name)) {
    if (!change.primary) throw new Error("The built-in address can only be made primary");
    db().prepare("UPDATE apps SET domain = ? WHERE id = ?").run(hostname, app.id);
    const fresh = findAppById(app.id);
    if (fresh) await syncRoutes(fresh);
    return;
  }
  const d = findDomain(hostname);
  if (!d || d.appId !== app.id) throw new Error("No such domain on this service");
  const builtIn = defaultDomain(app.name);
  if (change.redirectTo !== undefined) {
    const to = change.redirectTo;
    if (to !== null) {
      if (to === hostname) throw new Error("A domain can't redirect to itself");
      const target = findDomain(to);
      const ok = to === builtIn || (target && target.appId === app.id && !target.redirectTo);
      if (!ok) throw new Error("Redirect to one of this service's own domains that isn't itself a redirect");
      if (app.domain === hostname) throw new Error("The primary domain can't redirect. Make another domain primary first.");
    }
    db().prepare("UPDATE domains SET redirect_to = ? WHERE id = ?").run(to, d.id);
    // Domains that redirected here would now chain; send them straight to the final target.
    if (to !== null) db().prepare("UPDATE domains SET redirect_to = ? WHERE app_id = ? AND redirect_to = ?").run(to, app.id, hostname);
  }
  if (change.primary) {
    const now = findDomain(hostname);
    if (!now?.verifiedAt) throw new Error("Only a domain that points here can be primary");
    if (now.redirectTo) throw new Error("A redirecting domain can't be primary");
    db().prepare("UPDATE apps SET domain = ? WHERE id = ?").run(hostname, app.id);
  }
  const fresh = findAppById(app.id);
  if (fresh) await syncRoutes(fresh);
}

export { recommendedRecords };
