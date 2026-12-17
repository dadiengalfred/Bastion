import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit } from "./audit";
import { type ContainerState, containerState, docker, ensureNetwork, freePort, MANAGED_LABEL, NAME_RULE, NETWORK } from "./cli";
import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { type Engine, ENGINE_SPECS, ENGINES } from "./engines";

const PASSWORD_PURPOSE = "db-password";
export const DB_PORT_RANGE = [15000, 15999] as const;

const Row = z.object({
  id: z.number(),
  name: z.string(),
  engine: z.enum(ENGINES),
  version: z.string(),
  db_name: z.string(),
  username: z.string(),
  password: z.string(),
  host_port: z.number(),
  memory_mb: z.number(),
  created_at: z.number(),
  created_by: z.string(),
});

export type ManagedDatabase = {
  id: number;
  name: string;
  engine: Engine;
  version: string;
  dbName: string;
  username: string;
  hostPort: number;
  memoryMb: number;
  createdAt: number;
  createdBy: string;
  container: string;
};

function toDb(r: z.infer<typeof Row>): ManagedDatabase {
  return {
    id: r.id,
    name: r.name,
    engine: r.engine,
    version: r.version,
    dbName: r.db_name,
    username: r.username,
    hostPort: r.host_port,
    memoryMb: r.memory_mb,
    createdAt: r.created_at,
    createdBy: r.created_by,
    container: containerName(r.name),
  };
}

export const containerName = (name: string) => `bastion-db-${name}`;
const volumeName = (name: string) => `bastion-db-${name}`;

export const CreateDatabase = z.object({
  name: z.string().trim().toLowerCase().regex(NAME_RULE, "3–32 characters: lowercase letters, numbers and dashes"),
  engine: z.enum(ENGINES),
  version: z.string().max(10),
  memoryMb: z.number().int().min(64).max(4096),
});

export function listDatabases(): ManagedDatabase[] {
  return db()
    .prepare("SELECT * FROM databases ORDER BY created_at")
    .all()
    .map((r) => toDb(Row.parse(r)));
}

export function findDatabase(name: string): ManagedDatabase | null {
  const r = db().prepare("SELECT * FROM databases WHERE name = ?").get(name);
  return r ? toDb(Row.parse(r)) : null;
}

/** Credentials are only decrypted for the console and for an explicit, re-confirmed reveal. */
export function credentialsOf(d: ManagedDatabase) {
  const r = db().prepare("SELECT password FROM databases WHERE id = ?").get(d.id) as { password: string } | undefined;
  if (!r) throw new Error("Database not found");
  return { dbName: d.dbName, username: d.username, password: decrypt(r.password, PASSWORD_PURPOSE) };
}

export function connectionInfo(d: ManagedDatabase, reveal: boolean) {
  const spec = ENGINE_SPECS[d.engine];
  // The placeholder survives URL encoding, then becomes dots for display.
  const creds = reveal ? credentialsOf(d) : { dbName: d.dbName, username: d.username, password: "MASKED" };
  const show = (s: string) => (reveal ? s : s.replaceAll("MASKED", "••••••••"));
  return {
    internalUrl: show(spec.url(creds, d.container, spec.port)),
    tunnelUrl: show(spec.url(creds, "127.0.0.1", d.hostPort)),
    cli: show(spec.cli(creds, d.hostPort)),
    password: reveal ? creds.password : null,
  };
}

// In-memory progress for databases still being created; the image pull can take a minute.
const globalForJobs = globalThis as unknown as { bastionDbJobs?: Map<string, { state: "creating" | "failed"; error?: string }> };
const jobs = (globalForJobs.bastionDbJobs ??= new Map());

export function creationStatus(name: string) {
  return jobs.get(name) ?? null;
}

// Port choice and the insert that claims it happen one at a time, so databases created at the
// same moment can never be handed the same port.
let allocation: Promise<unknown> = Promise.resolve();
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = allocation.then(fn, fn);
  allocation = next.catch(() => undefined);
  return next;
}

const READY_TIMEOUT_MS = 4 * 60_000;

/** Waits until Docker reports the container healthy; the database isn't usable before that. */
async function waitHealthy(container: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const state = await containerState(container);
    if (state?.health === "healthy") return;
    if (state && !state.running && state.status === "exited") throw new Error("The container exited while starting. See its logs.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  // "unhealthy" on a busy server often recovers, so only the deadline or a crash counts as failure.
  throw new Error("It didn't become healthy within 4 minutes. See its logs.");
}

function randomPassword(): string {
  // URL-safe and shell-safe, so it can be pasted anywhere without escaping.
  return randomBytes(24).toString("base64url").replace(/[-_]/g, "x");
}

export async function createDatabase(
  input: z.infer<typeof CreateDatabase>,
  actor: { id: number; username: string },
  ip: string,
): Promise<ManagedDatabase> {
  const spec = ENGINE_SPECS[input.engine];
  if (!spec.versions.includes(input.version)) throw new Error("Unsupported version");
  if (input.memoryMb < spec.minMemoryMb) throw new Error(`${spec.label} needs at least ${spec.minMemoryMb} MB to run reliably`);
  return serialized(() => insertAndStart(input, spec, actor, ip));
}

async function insertAndStart(
  input: z.infer<typeof CreateDatabase>,
  spec: (typeof ENGINE_SPECS)[Engine],
  actor: { id: number; username: string },
  ip: string,
): Promise<ManagedDatabase> {
  if (findDatabase(input.name)) throw new Error("A database with that name already exists");
  const taken = new Set(listDatabases().map((d) => d.hostPort));
  const hostPort = await freePort(DB_PORT_RANGE[0], DB_PORT_RANGE[1], taken);
  const creds = {
    dbName: input.name.replace(/-/g, "_"),
    // MySQL forbids a second "root"; Mongo's root user is ours to name.
    username: input.engine === "redis" ? "default" : `${input.name.replace(/-/g, "_").slice(0, 24)}_user`,
    password: randomPassword(),
  };
  const now = Date.now();
  const result = db()
    .prepare(
      `INSERT INTO databases (name, engine, version, db_name, username, password, host_port, memory_mb, created_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.name,
      input.engine,
      input.version,
      creds.dbName,
      creds.username,
      encrypt(creds.password, PASSWORD_PURPOSE),
      hostPort,
      input.memoryMb,
      now,
      actor.username,
    );
  const created = findDatabase(input.name);
  if (!created || Number(result.changes) !== 1) throw new Error("Database was not saved");

  jobs.set(input.name, { state: "creating" });
  void (async () => {
    try {
      await ensureNetwork();
      const envArgs = Object.entries(spec.env(creds)).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
      const health = spec.health(creds);
      const r = await docker(
        [
          "run",
          "-d",
          "--name",
          created.container,
          "--network",
          NETWORK,
          "--restart",
          "unless-stopped",
          "--memory",
          `${input.memoryMb}m`,
          "--cpus",
          "1",
          "--label",
          MANAGED_LABEL,
          "--label",
          "dev.bastion.kind=database",
          "--label",
          `dev.bastion.name=${input.name}`,
          // Reachable only from this server (SSH tunnel) and from apps on the bastion network.
          "-p",
          `127.0.0.1:${hostPort}:${spec.port}`,
          "-v",
          `${volumeName(input.name)}:${spec.dataPath}`,
          "--health-cmd",
          health.map((a) => (/[\s'"]/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a)).join(" "),
          "--health-interval",
          "10s",
          "--health-retries",
          "6",
          "--health-start-period",
          "60s",
          ...envArgs,
          spec.image(input.version),
          ...(spec.command ? spec.command(creds) : []),
        ],
        { timeoutMs: 10 * 60_000 },
      );
      if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").slice(-3).join(" ") || "docker run failed");
      await waitHealthy(created.container);
      jobs.delete(input.name);
      audit({ actor, ip, action: "database.ready", target: input.name });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      jobs.set(input.name, { state: "failed", error: message });
      audit({ actor, ip, action: "database.ready", target: input.name, detail: { error: message.slice(0, 300) }, ok: false });
    }
  })();
  return created;
}

export async function databaseState(d: ManagedDatabase): Promise<ContainerState | null> {
  const state = await containerState(d.container);
  // A start that timed out but later came good shouldn't keep showing as failed.
  if (state?.health === "healthy" && jobs.get(d.name)?.state === "failed") jobs.delete(d.name);
  return state;
}

export async function databaseAction(d: ManagedDatabase, action: "start" | "stop" | "restart"): Promise<void> {
  const r = await docker([action, d.container], { timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${action} failed`);
}

export async function deleteDatabase(d: ManagedDatabase, keepData: boolean): Promise<void> {
  await docker(["rm", "-f", d.container], { timeoutMs: 60_000 });
  if (!keepData) await docker(["volume", "rm", volumeName(d.name)], { timeoutMs: 60_000 });
  db().prepare("DELETE FROM databases WHERE id = ?").run(d.id);
  jobs.delete(d.name);
}

export async function databaseLogs(d: ManagedDatabase, lines = 200): Promise<string> {
  const r = await docker(["logs", "--tail", String(lines), "--timestamps", d.container], { timeoutMs: 15_000 });
  return (r.stdout + r.stderr).slice(-100_000);
}

/** Runs one console input through the engine's own CLI inside the container. */
export function runQuery(d: ManagedDatabase, input: string) {
  return runInContainer(d.engine, d.container, credentialsOf(d), input);
}

/** The console for any database container, whichever part of Bastion runs it. */
export async function runInContainer(engine: Engine, container: string, creds: { dbName: string; username: string; password: string }, input: string) {
  const spec = ENGINE_SPECS[engine];
  const { env, argv } = spec.exec(creds, input);
  const envArgs = Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  const started = Date.now();
  const r = await docker(["exec", ...envArgs, container, ...argv], { timeoutMs: 30_000, maxBytes: 1024 * 1024 });
  return {
    ok: r.code === 0 && !r.timedOut,
    output: (r.stdout + (r.stderr ? (r.stdout ? "\n" : "") + r.stderr : "")).slice(0, 200_000),
    timedOut: r.timedOut,
    ms: Date.now() - started,
  };
}
