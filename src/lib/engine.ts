import "server-only";
import { createEngine, type Engine, fromEngineDomains } from "./enginecore";
import { env } from "./env";

let cached: Engine | null | undefined;

/** The deployment engine, or null when this install hasn't been connected to one. */
export function engine(): Engine | null {
  if (cached !== undefined) return cached;
  const { COOLIFY_API_URL, COOLIFY_API_TOKEN } = env();
  cached = COOLIFY_API_URL && COOLIFY_API_TOKEN ? createEngine({ baseUrl: COOLIFY_API_URL, token: COOLIFY_API_TOKEN }, fetch) : null;
  return cached;
}

export function requireEngine(): Engine {
  const e = engine();
  if (!e) throw new Error("The deployment engine isn't connected on this server.");
  return e;
}

const PROJECT_NAME = "Bastion";
export const ENVIRONMENT = "production";

type Context = { projectUuid: string; serverUuid: string };
let context: Context | undefined;

/** Everything Bastion deploys goes into one engine project on this server. Created on first use. */
export async function engineContext(): Promise<Context> {
  if (context) return context;
  const e = requireEngine();
  const [servers, projects] = await Promise.all([e.servers(), e.projects()]);
  const server = servers.find((s) => s.name === "localhost") ?? servers[0];
  if (!server) throw new Error("The deployment engine has no server to deploy to.");
  const projectUuid =
    projects.find((p) => p.name === PROJECT_NAME)?.uuid ??
    (await e.createProject(PROJECT_NAME, "Services deployed from the Bastion panel")).uuid;
  context = { projectUuid, serverUuid: server.uuid };
  return context;
}

/** Default address for a service, e.g. shop → shop.<apps domain>. Null when routing is off. */
export function defaultHost(name: string): string | null {
  const apps = env().BASTION_APPS_DOMAIN;
  return apps ? `${name}.${apps}` : null;
}

/** True when some engine app serves this hostname; Caddy asks before issuing a certificate. */
export async function engineServes(hostname: string): Promise<boolean> {
  const e = engine();
  if (!e) return false;
  // Scanners send random names in TLS handshakes; one engine call per 30s is enough to answer them.
  if (!served || Date.now() - served.at > 30_000) {
    const [apps, catalogueApps] = await Promise.all([e.applications(), catalogueAppHosts()]);
    served = {
      at: Date.now(),
      hosts: new Set([...apps.flatMap((a) => fromEngineDomains(a.fqdn)), ...catalogueApps.flatMap((s) => s.hosts)]),
    };
  }
  return served.hosts.has(hostname.toLowerCase());
}

let served: { at: number; hosts: Set<string> } | undefined;

/** Addresses of every catalogue app's components. The engine's list leaves them out, so each is read. */
export async function catalogueAppHosts(): Promise<{ uuid: string; name: string; hosts: string[] }[]> {
  const e = requireEngine();
  const list = await e.services();
  const details = await Promise.all(list.map((s) => e.service(s.uuid).catch(() => null)));
  return details
    .filter((d) => d !== null)
    .map((d) => ({ uuid: d.uuid, name: d.name, hosts: (d.applications ?? []).flatMap((c) => fromEngineDomains(c.fqdn)) }));
}

/** Call after changing an app's domains so the next certificate request sees them. */
export function forgetServedHosts() {
  served = undefined;
}

/**
 * Why a hostname can't go to an engine app, or null if it's free. Checks the panel's own names,
 * other sites in Caddy, services from the older deployer, and other engine apps.
 */
export async function hostTaken(hostname: string, exceptUuid: string | null): Promise<string | null> {
  const { isReservedHost } = await import("./routes");
  const { servedElsewhere } = await import("./domains");
  const { findDomain } = await import("./domainstore");
  const { listApps, findAppById } = await import("./apps");
  if (isReservedHost(hostname)) return `${hostname} belongs to the panel's own addresses`;
  if (servedElsewhere(hostname)) return `${hostname} is already served by another site on this server`;
  const legacyDomain = findDomain(hostname);
  if (legacyDomain) return `${hostname} is already used by ${findAppById(legacyDomain.appId)?.name ?? "another service"}`;
  const legacy = listApps().find((a) => defaultHost(a.name) === hostname);
  if (legacy) return `${hostname} is already used by ${legacy.name}`;
  const other = (await requireEngine().applications()).find(
    (a) => a.uuid !== exceptUuid && fromEngineDomains(a.fqdn).includes(hostname),
  );
  if (other) return `${hostname} is already used by ${other.name}`;
  const fromCatalogue = (await catalogueAppHosts()).find((s) => s.uuid !== exceptUuid && s.hosts.includes(hostname));
  return fromCatalogue ? `${hostname} is already used by ${fromCatalogue.name}` : null;
}

/** An engine database with what the console, studio and app links need. */
export async function engineDatabase(uuid: string) {
  const { DB_TYPES, dbTypeOf, parseConnection } = await import("./enginecore");
  const e = requireEngine();
  const db = await e.database(uuid);
  const type = dbTypeOf(db);
  const conn = parseConnection(db.internal_db_url, type ? DB_TYPES[type].port : 0);
  // Mongo's URL names no database; the console needs one to start in.
  if (conn && type === "mongodb" && !conn.dbName) {
    const initial = (db as Record<string, unknown>).mongo_initdb_database;
    conn.dbName = typeof initial === "string" && initial ? initial : "admin";
  }
  return { e, db, type, conn };
}

export async function engineStudioTarget(uuid: string) {
  const { DB_TYPES } = await import("./enginecore");
  const { db, type, conn } = await engineDatabase(uuid);
  const studio = type ? DB_TYPES[type].studio : null;
  if (!studio || !conn) return null;
  const { ENGINE_NETWORK } = await import("./engineapi");
  return {
    name: db.name,
    engine: studio,
    container: db.uuid,
    network: ENGINE_NETWORK,
    creds: { dbName: conn.dbName, username: conn.username, password: conn.password },
  };
}
