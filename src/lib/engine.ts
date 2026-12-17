import "server-only";
import { createEngine, type Engine, fromEngineDomains, localEngineHosts } from "./enginecore";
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

export type Target = { projectUuid: string; serverUuid: string; local: boolean; domain: string | null };

/**
 * Where a new app goes: this server unless another usable one is named. Apps here get addresses
 * under the panel's apps domain (fronted by Caddy); apps elsewhere get <ip>.sslip.io names served by
 * that server's own proxy.
 */
export async function engineTarget(serverUuid?: string | null): Promise<Target> {
  const { projectUuid, serverUuid: localUuid } = await engineContext();
  if (!serverUuid || serverUuid === localUuid) {
    return { projectUuid, serverUuid: localUuid, local: true, domain: env().BASTION_APPS_DOMAIN || null };
  }
  const { sslipDomain, EngineError } = await import("./enginecore");
  const server = await requireEngine().server(serverUuid);
  // EngineError with a 4xx status, so routes answer "can't do that" rather than a server error.
  if (!(server.is_usable ?? server.settings?.is_usable)) {
    throw new EngineError(`${server.name} isn't ready yet. Finish setting it up on the Servers page.`, 409, "/servers");
  }
  if (server.settings?.is_build_server) throw new EngineError(`${server.name} is a build server and can't run apps.`, 409, "/servers");
  return { projectUuid, serverUuid: server.uuid, local: false, domain: sslipDomain(server.ip) };
}

/** Default address for a service, e.g. shop → shop.<apps domain>. Null when routing is off. */
export function defaultHost(name: string): string | null {
  const apps = env().BASTION_APPS_DOMAIN;
  return apps ? `${name}.${apps}` : null;
}

/** True when an engine app on this server serves this hostname; Caddy asks before issuing a certificate. */
export async function engineServes(hostname: string): Promise<boolean> {
  const e = engine();
  if (!e) return false;
  // Scanners send random names in TLS handshakes; one engine call per 30s is enough to answer them.
  if (!served || Date.now() - served.at > 30_000) {
    const [apps, catalogueApps] = await Promise.all([e.applications(), catalogueAppHosts()]);
    served = {
      at: Date.now(),
      hosts: new Set([...apps.flatMap((a) => localEngineHosts(a.fqdn)), ...catalogueApps.flatMap((s) => s.localHosts)]),
    };
  }
  return served.hosts.has(hostname.toLowerCase());
}

let served: { at: number; hosts: Set<string> } | undefined;

/** Addresses of every catalogue app's components. The engine's list leaves them out, so each is read. */
export async function catalogueAppHosts(): Promise<{ uuid: string; name: string; hosts: string[]; localHosts: string[] }[]> {
  const e = requireEngine();
  const list = await e.services();
  const details = await Promise.all(list.map((s) => e.service(s.uuid).catch(() => null)));
  return details
    .filter((d) => d !== null)
    .map((d) => ({
      uuid: d.uuid,
      name: d.name,
      hosts: (d.applications ?? []).flatMap((c) => fromEngineDomains(c.fqdn)),
      localHosts: (d.applications ?? []).flatMap((c) => localEngineHosts(c.fqdn)),
    }));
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

/** True when a resource runs on this machine, where the panel can reach its containers and files. */
export async function isHere(resource: unknown): Promise<boolean> {
  const { serverOf } = await import("./enginecore");
  const { serverUuid } = await engineContext();
  return (serverOf(resource) ?? serverUuid) === serverUuid;
}

export const ELSEWHERE = "This works only for databases on this server; this one runs on another server.";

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
  return { e, db, type, conn, here: await isHere(db) };
}

export async function engineStudioTarget(uuid: string) {
  const { DB_TYPES } = await import("./enginecore");
  const { db, type, conn, here } = await engineDatabase(uuid);
  const studio = type ? DB_TYPES[type].studio : null;
  if (!studio || !conn || !here) return null;
  const { ENGINE_NETWORK } = await import("./engineapi");
  return {
    name: db.name,
    engine: studio,
    container: db.uuid,
    network: ENGINE_NETWORK,
    creds: { dbName: conn.dbName, username: conn.username, password: conn.password },
  };
}

/** Servers new apps can go to, this one first; for the "Server" choice on create forms. */
export async function deployTargets(): Promise<{ uuid: string; label: string }[]> {
  const e = engine();
  if (!e) return [];
  try {
    const [{ serverUuid }, servers] = await Promise.all([engineContext(), e.servers()]);
    const others = servers.filter(
      (s) => s.uuid !== serverUuid && !s.is_coolify_host && (s.is_usable ?? s.settings?.is_usable) && !s.settings?.is_build_server,
    );
    return [{ uuid: serverUuid, label: "This server" }, ...others.map((s) => ({ uuid: s.uuid, label: `${s.name} (${s.ip})` }))];
  } catch {
    return [];
  }
}

/** Uuid → display name for every server, for "runs on" lines. */
export async function serverNames(): Promise<Map<string, string>> {
  const e = engine();
  if (!e) return new Map();
  const [{ serverUuid }, servers] = await Promise.all([engineContext(), e.servers()]);
  return new Map(servers.map((s) => [s.uuid, s.uuid === serverUuid ? "This server" : s.name]));
}

/** Null for this machine, otherwise the name of the server a resource runs on. */
export async function elsewhereName(resource: unknown): Promise<string | null> {
  const { serverOf } = await import("./enginecore");
  const where = serverOf(resource);
  const { serverUuid } = await engineContext();
  if (!where || where === serverUuid) return null;
  return (await serverNames().catch(() => new Map<string, string>())).get(where) ?? "another server";
}
