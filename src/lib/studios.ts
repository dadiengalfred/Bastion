import "server-only";
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { containerState, docker, ensureNetwork, freePort, MANAGED_LABEL, NETWORK } from "./cli";
import { credentialsOf, type ManagedDatabase } from "./databases";
import { env } from "./env";
import type { Engine } from "./engines";
import { routeSite, unrouteSite } from "./routes";

export const STUDIO_PORT_RANGE = [17000, 17999] as const;

type Creds = { dbName: string; username: string; password: string };

/** What a studio needs to know about a database, whichever part of Bastion runs it. */
export type StudioTarget = { name: string; engine: Engine; container: string; network: string; creds: Creds; port?: number };

export function legacyStudioTarget(d: ManagedDatabase): StudioTarget {
  return { name: d.name, engine: d.engine, container: d.container, network: NETWORK, creds: credentialsOf(d) };
}

type StudioSpec = {
  label: string;
  image: string;
  port: number;
  command?: string[];
  env: (d: StudioTarget, c: Creds, publicUrl: string | null) => Record<string, string>;
};

// Each studio logs in by itself with the database's own credentials. There is no second login
// page to attack: the only way in is a panel session that passes Caddy's forward_auth check.
export const STUDIOS: Record<Engine, StudioSpec> = {
  postgres: {
    label: "pgweb",
    image: "sosedoff/pgweb:0.16.2",
    port: 8081,
    // --lock-session stops the studio from being pointed at any other server.
    command: ["/usr/bin/pgweb", "--bind=0.0.0.0", "--listen=8081", "--lock-session", "--skip-open"],
    env: (d, c) => ({
      DATABASE_URL: `postgres://${c.username}:${encodeURIComponent(c.password)}@${d.container}:5432/${c.dbName}?sslmode=disable`,
    }),
  },
  mysql: {
    label: "phpMyAdmin",
    image: "phpmyadmin:5.2",
    port: 80,
    env: (d, c, publicUrl) => ({
      PMA_HOST: d.container,
      PMA_USER: c.username,
      PMA_PASSWORD: c.password,
      PMA_ARBITRARY: "0",
      UPLOAD_LIMIT: "256M",
      ...(publicUrl ? { PMA_ABSOLUTE_URI: `${publicUrl}/` } : {}),
    }),
  },
  mariadb: {
    label: "phpMyAdmin",
    image: "phpmyadmin:5.2",
    port: 80,
    env: (d, c, publicUrl) => ({
      PMA_HOST: d.container,
      PMA_USER: c.username,
      PMA_PASSWORD: c.password,
      PMA_ARBITRARY: "0",
      UPLOAD_LIMIT: "256M",
      ...(publicUrl ? { PMA_ABSOLUTE_URI: `${publicUrl}/` } : {}),
    }),
  },
  mongodb: {
    label: "Mongo Express",
    image: "mongo-express:1.0.2",
    port: 8081,
    env: (d, c) => ({
      ME_CONFIG_MONGODB_URL: `mongodb://${c.username}:${encodeURIComponent(c.password)}@${d.container}:27017/?authSource=admin`,
      ME_CONFIG_MONGODB_ENABLE_ADMIN: "true",
      ME_CONFIG_BASICAUTH: "false",
      ME_CONFIG_BASICAUTH_ENABLED: "false",
      ME_CONFIG_SITE_COOKIESECRET: randomBytes(24).toString("hex"),
      ME_CONFIG_SITE_SESSIONSECRET: randomBytes(24).toString("hex"),
    }),
  },
  redis: {
    label: "Redis Commander",
    image: "rediscommander/redis-commander:latest",
    port: 8081,
    env: (d, c) => ({ REDIS_HOSTS: `${d.name}:${d.container}:6379:0:${c.password}` }),
  },
};

const studioContainer = (d: StudioTarget) => `bastion-studio-${d.name}`;
const siteKey = (d: StudioTarget) => `studio-${d.name}`;

export function studioDomain(d: StudioTarget): string | null {
  const base = env().BASTION_APPS_DOMAIN;
  return base && env().BASTION_PROXY_DIR ? `studio-${d.name}.${base}` : null;
}

async function hostPortOf(container: string): Promise<number | null> {
  const r = await docker(["port", container], { timeoutMs: 10_000 });
  const port = r.stdout.match(/127\.0\.0\.1:(\d+)/)?.[1];
  return port ? Number(port) : null;
}

export async function studioStatus(d: StudioTarget): Promise<{ running: boolean; url: string | null }> {
  const state = await containerState(studioContainer(d));
  if (!state?.running) return { running: false, url: null };
  const domain = studioDomain(d);
  if (domain) return { running: true, url: `https://${domain}` };
  const port = await hostPortOf(studioContainer(d));
  return { running: true, url: port ? `http://127.0.0.1:${port}` : null };
}

async function waitAnswering(port: number): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000), redirect: "manual" });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error("The studio didn't start within 90 seconds. Try again, or check the server's memory.");
}

// Port choice and `docker run` happen one at a time, so studios opened together get different ports.
let queue: Promise<unknown> = Promise.resolve();

/** Docker ends errors with a blank line and "Run 'docker run --help'"; keep the line that explains. */
function dockerError(stderr: string): string {
  const lines = stderr.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("Run 'docker"));
  return (lines.at(-1) ?? "").replace(/^docker: /, "") || "Couldn't start the studio";
}

/** Starts (or reuses) the database's studio and returns the address to open. */
export function openStudio(d: StudioTarget): Promise<string> {
  const next = queue.then(() => startStudio(d), () => startStudio(d));
  queue = next.catch(() => undefined);
  return next;
}

async function startStudio(d: StudioTarget): Promise<string> {
  const name = studioContainer(d);
  const spec = STUDIOS[d.engine];
  let state = await containerState(name);
  // A studio left half-created by a failed start is cleared and made again.
  if (state && state.status === "created") {
    await docker(["rm", "-f", name], { timeoutMs: 30_000 });
    state = null;
  }
  if (state && !state.running) await docker(["start", name], { timeoutMs: 60_000 });

  if (!state) {
    const taken = new Set<number>();
    const ls = await docker(["ps", "--filter", "label=dev.bastion.kind=studio", "--format", "{{.Ports}}"], { timeoutMs: 10_000 });
    for (const m of ls.stdout.matchAll(/127\.0\.0\.1:(\d+)/g)) taken.add(Number(m[1]));
    const port = await freePort(STUDIO_PORT_RANGE[0], STUDIO_PORT_RANGE[1], taken);
    const domain = studioDomain(d);
    const vars = spec.env(d, d.creds, domain ? `https://${domain}` : null);
    // Credentials go through a private file deleted right after `docker run`, never argv.
    const envFile = join(env().BASTION_DATA_DIR, `studio-env-${d.name}-${Date.now()}`);
    writeFileSync(envFile, `${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join("\n")}\n`, { mode: 0o600 });
    try {
      if (d.network === NETWORK) await ensureNetwork();
      const r = await docker(
        [
          "run",
          "-d",
          "--name",
          name,
          "--network",
          d.network,
          "--restart",
          "unless-stopped",
          "--memory",
          "256m",
          "--cpus",
          "0.5",
          "--pids-limit",
          "256",
          "--security-opt",
          "no-new-privileges",
          "--label",
          MANAGED_LABEL,
          "--label",
          "dev.bastion.kind=studio",
          "--label",
          `dev.bastion.name=${d.name}`,
          "-p",
          `127.0.0.1:${port}:${spec.port}`,
          "--env-file",
          envFile,
          spec.image,
          ...(spec.command ?? []),
        ],
        { timeoutMs: 10 * 60_000 },
      );
      if (r.code !== 0) {
        await docker(["rm", "-f", name], { timeoutMs: 30_000 });
        throw new Error(dockerError(r.stderr));
      }
    } finally {
      rmSync(envFile, { force: true });
    }
  }

  const port = await hostPortOf(name);
  if (!port) throw new Error("The studio has no port");
  await waitAnswering(port);
  const domain = studioDomain(d);
  if (!domain) return `http://127.0.0.1:${port}`;
  await routeSite(siteKey(d), domain, port, { panelAuth: true });
  return `https://${domain}`;
}

export async function closeStudio(d: StudioTarget): Promise<void> {
  await unrouteSite(siteKey(d));
  await docker(["rm", "-f", studioContainer(d)], { timeoutMs: 60_000 });
}
