import "server-only";
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { z } from "zod";
import { audit } from "./audit";
import { containerState, docker, ensureNetwork, freePort, MANAGED_LABEL, NAME_RULE, NETWORK, run, runLogged } from "./cli";
import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { env } from "./env";
import { credentialsOf, databaseState, listDatabases, type ManagedDatabase } from "./databases";
import { ENGINE_SPECS } from "./engines";
import { smtpConfig } from "./mail";
import { mailKeys, mailVars } from "./mailcore";
import {
  ciBaseUrl,
  databaseVars,
  type EnvTemplate,
  expandRefs,
  isPublicKey,
  productionEnv,
  readEnvTemplate,
} from "./envtemplate";
import { DOCKERIGNORE, detect, FRAMEWORKS, type Tree } from "./frameworks";
import { appRoutes } from "./domainstore";
import { defaultDomain, RESERVED_NAMES, routeApp, unrouteApp } from "./routes";

const ENV_PURPOSE = "app-env";
export const APP_PORT_RANGE = [16000, 16999] as const;
const KEEP_IMAGES = 3;

// --- Rows ----------------------------------------------------------------------------------------

const AppRow = z.object({
  id: z.number(),
  name: z.string(),
  source: z.enum(["git", "image"]),
  repo_url: z.string().nullable(),
  branch: z.string().nullable(),
  root_dir: z.string().nullable(),
  image: z.string().nullable(),
  framework: z.string().nullable(),
  port: z.number().nullable(),
  install_command: z.string().nullable(),
  build_command: z.string().nullable(),
  start_command: z.string().nullable(),
  domain: z.string().nullable(),
  memory_mb: z.number(),
  cpus: z.number(),
  env: z.string().nullable(),
  env_template: z.string().nullable().optional(),
  env_changed_at: z.number().nullable().optional(),
  mail_linked: z.number().optional(),
  current_deployment: z.number().nullable(),
  created_at: z.number(),
  created_by: z.string(),
});

export type App = {
  id: number;
  name: string;
  source: "git" | "image";
  repoUrl: string | null;
  branch: string | null;
  rootDir: string | null;
  image: string | null;
  framework: string | null;
  port: number | null;
  installCommand: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  domain: string | null;
  memoryMb: number;
  cpus: number;
  envTemplate: EnvTemplate | null;
  envChangedAt: number | null;
  /** Sends mail through the server's SMTP settings; its MAIL_* keys follow them when they change. */
  mailLinked: boolean;
  currentDeployment: number | null;
  createdAt: number;
  createdBy: string;
};

function toApp(r: z.infer<typeof AppRow>): App {
  return {
    id: r.id,
    name: r.name,
    source: r.source,
    repoUrl: r.repo_url,
    branch: r.branch,
    rootDir: r.root_dir,
    image: r.image,
    framework: r.framework,
    port: r.port,
    installCommand: r.install_command,
    buildCommand: r.build_command,
    startCommand: r.start_command,
    domain: r.domain,
    memoryMb: r.memory_mb,
    cpus: r.cpus,
    envTemplate: parseStoredTemplate(r.env_template ?? null),
    envChangedAt: r.env_changed_at ?? null,
    mailLinked: r.mail_linked === 1,
    currentDeployment: r.current_deployment,
    createdAt: r.created_at,
    createdBy: r.created_by,
  };
}

const StoredTemplate = z.object({ file: z.string(), entries: z.array(z.tuple([z.string(), z.string()])) });
function parseStoredTemplate(text: string | null): EnvTemplate | null {
  if (!text) return null;
  try {
    return StoredTemplate.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

const DeploymentRow = z.object({
  id: z.number(),
  app_id: z.number(),
  number: z.number(),
  status: z.enum(["queued", "building", "starting", "live", "failed", "superseded", "cancelled"]),
  commit_sha: z.string().nullable(),
  framework: z.string().nullable(),
  image_tag: z.string().nullable(),
  container: z.string().nullable(),
  host_port: z.number().nullable(),
  app_port: z.number().nullable(),
  error: z.string().nullable(),
  created_at: z.number(),
  finished_at: z.number().nullable(),
  created_by: z.string(),
});

export type Deployment = {
  id: number;
  appId: number;
  /** Counts from 1 within its service; what people see. */
  number: number;
  status: z.infer<typeof DeploymentRow>["status"];
  commitSha: string | null;
  framework: string | null;
  imageTag: string | null;
  container: string | null;
  hostPort: number | null;
  appPort: number | null;
  error: string | null;
  createdAt: number;
  finishedAt: number | null;
  createdBy: string;
};

function toDeployment(r: z.infer<typeof DeploymentRow>): Deployment {
  return {
    id: r.id,
    appId: r.app_id,
    number: r.number,
    status: r.status,
    commitSha: r.commit_sha,
    framework: r.framework,
    imageTag: r.image_tag,
    container: r.container,
    hostPort: r.host_port,
    appPort: r.app_port,
    error: r.error,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    createdBy: r.created_by,
  };
}

// --- Input validation ----------------------------------------------------------------------------

// Public https Git URLs only: no credentials in the URL, no ssh://, file:// or local paths.
const RepoUrl = z
  .string()
  .trim()
  .max(300)
  .regex(/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/[A-Za-z0-9._~/-]+$/, "Use a public https:// Git URL");
const Branch = z
  .string()
  .trim()
  .max(100)
  .regex(/^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]+$/, "That isn't a valid branch name");
const RootDir = z
  .string()
  .trim()
  .max(200)
  .regex(/^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]*$/, "Root directory must be a path inside the repository");
const Image = z
  .string()
  .trim()
  .max(250)
  .regex(/^[a-z0-9][a-z0-9._/:@-]*$/, "That isn't a valid image name, e.g. nginx:alpine or ghcr.io/me/app:1.0");
const Command = z.string().trim().max(500);
const optional = <T extends z.ZodType>(s: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), s.nullable().optional());

const Settings = z.object({
  branch: optional(Branch),
  rootDir: optional(RootDir),
  image: optional(Image),
  port: optional(z.coerce.number().int().min(1).max(65535)),
  installCommand: optional(Command),
  buildCommand: optional(Command),
  startCommand: optional(Command),
  memoryMb: z.coerce.number().int().min(128).max(8192),
  cpus: z.coerce.number().min(0.25).max(8),
});
export const UpdateApp = Settings;

export const CreateApp = Settings.extend({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(NAME_RULE, "3–32 characters: lowercase letters, numbers and dashes")
    .refine((n) => !RESERVED_NAMES.has(n) && !n.startsWith("studio-"), "That name is reserved"),
  source: z.enum(["git", "image"]),
  repoUrl: optional(RepoUrl),
  // From the inspect step: shapes how a linked database is written (Laravel wants DB_* keys).
  framework: optional(z.enum(Object.keys(FRAMEWORKS) as [keyof typeof FRAMEWORKS, ...(keyof typeof FRAMEWORKS)[]])),
  envText: optional(z.string().max(100_000)),
  // An existing database's name, or "new:<engine>" to create one for this app.
  database: optional(z.string().trim().max(48)),
  // Send mail through the server's SMTP settings from the first deploy.
  mail: z.boolean().optional(),
}).superRefine((v, ctx) => {
  if (v.source === "git" && !v.repoUrl) ctx.addIssue({ code: "custom", message: "Enter the repository URL" });
  if (v.source === "image" && !v.image) ctx.addIssue({ code: "custom", message: "Enter the image name" });
});

// --- Environment variables -----------------------------------------------------------------------

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/** Parses `KEY=value` lines; blank lines and `#` comments are skipped. */
export function parseEnvText(text: string): { vars: Record<string, string> } | { error: string } {
  const vars: Record<string, string> = {};
  const lines = text.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    const key = (eq === -1 ? line : line.slice(0, eq)).trim().replace(/^export\s+/, "");
    if (!ENV_KEY.test(key)) return { error: `Line ${i + 1}: "${key.slice(0, 40)}" isn't a valid variable name` };
    let value = eq === -1 ? "" : line.slice(eq + 1).trim();
    if (value.length >= 2 && /^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    vars[key] = value;
  }
  if (Object.keys(vars).length > 300) return { error: "At most 300 variables" };
  return { vars };
}

export function formatEnv(vars: Record<string, string>): string {
  return Object.entries(vars)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

export function getEnv(app: App): Record<string, string> {
  const r = db().prepare("SELECT env FROM apps WHERE id = ?").get(app.id) as { env: string | null } | undefined;
  if (!r?.env) return {};
  return z.record(z.string(), z.string()).parse(JSON.parse(decrypt(r.env, ENV_PURPOSE)));
}

/** `touch: false` is for values the deploy itself fills in, which the running version already has. */
export function setEnv(app: App, vars: Record<string, string>, { touch = true } = {}): void {
  const value = Object.keys(vars).length ? encrypt(JSON.stringify(vars), ENV_PURPOSE) : null;
  if (touch) db().prepare("UPDATE apps SET env = ?, env_changed_at = ? WHERE id = ?").run(value, Date.now(), app.id);
  else db().prepare("UPDATE apps SET env = ? WHERE id = ?").run(value, app.id);
}

/** Adds or replaces only the given keys; the rest stay as they are, unseen. */
export function mergeEnv(app: App, add: Record<string, string>): string[] {
  const vars = { ...getEnv(app), ...add };
  if (Object.keys(vars).length > 300) throw new Error("At most 300 variables");
  setEnv(app, vars);
  return Object.keys(vars);
}

export function removeEnvKey(app: App, key: string): string[] {
  const vars = getEnv(app);
  delete vars[key];
  setEnv(app, vars);
  return Object.keys(vars);
}

/** Wires a managed database in without its password ever passing through the browser. */
export function linkDatabase(app: App, database: ManagedDatabase, key?: string | null): string[] {
  const spec = ENGINE_SPECS[database.engine];
  const creds = credentialsOf(database);
  const add = databaseVars(
    app.framework,
    database.engine,
    creds,
    database.container,
    spec.port,
    spec.url(creds, database.container, spec.port),
    key,
  );
  return mergeEnv(app, add);
}

const templateKeys = (app: App) => app.envTemplate?.entries.map(([k]) => k) ?? [];

/** Gives the app the server's SMTP settings, in the names its framework reads. */
export function linkMail(app: App, hintKeys: string[] = []): string[] {
  const smtp = smtpConfig();
  if (!smtp) throw new Error("Set up email first (Email in the sidebar)");
  const keys = mergeEnv(app, mailVars(app.framework, smtp, [...templateKeys(app), ...hintKeys]));
  db().prepare("UPDATE apps SET mail_linked = 1 WHERE id = ?").run(app.id);
  return keys;
}

/** Removes exactly the keys a link sets, leaving anything else the user added alone. */
export function unlinkMail(app: App): string[] {
  const vars = getEnv(app);
  for (const key of mailKeys(app.framework, templateKeys(app))) delete vars[key];
  setEnv(app, vars);
  db().prepare("UPDATE apps SET mail_linked = 0 WHERE id = ?").run(app.id);
  return Object.keys(vars);
}

/** After the SMTP settings change, rewrites them into every linked app. Returns those apps' names. */
export function resyncMailApps(): string[] {
  const smtp = smtpConfig();
  const changed: string[] = [];
  for (const app of listApps().filter((a) => a.mailLinked)) {
    if (smtp) mergeEnv(app, mailVars(app.framework, smtp, templateKeys(app)));
    else unlinkMail(app);
    changed.push(app.name);
  }
  return changed;
}

/** The variables changed after the newest deploy started, so what's running doesn't have them. */
export function envNeedsRedeploy(app: App): boolean {
  if (!app.envChangedAt) return false;
  const latest = db().prepare("SELECT MAX(created_at) AS t FROM deployments WHERE app_id = ?").get(app.id) as { t: number | null };
  return latest.t != null && app.envChangedAt > latest.t;
}

export function envKeys(app: App): string[] {
  return Object.keys(getEnv(app));
}

// --- Queries -------------------------------------------------------------------------------------

export function listApps(): App[] {
  recoverInterrupted();
  return db()
    .prepare("SELECT * FROM apps ORDER BY created_at")
    .all()
    .map((r) => toApp(AppRow.parse(r)));
}

export function findApp(name: string): App | null {
  recoverInterrupted();
  const r = db().prepare("SELECT * FROM apps WHERE name = ?").get(name);
  return r ? toApp(AppRow.parse(r)) : null;
}

export function findAppById(id: number): App | null {
  const r = db().prepare("SELECT * FROM apps WHERE id = ?").get(id);
  return r ? toApp(AppRow.parse(r)) : null;
}

export function listDeployments(app: App, limit = 20): Deployment[] {
  return db()
    .prepare("SELECT * FROM deployments WHERE app_id = ? ORDER BY id DESC LIMIT ?")
    .all(app.id, limit)
    .map((r) => toDeployment(DeploymentRow.parse(r)));
}

export function findDeployment(app: App, id: number): Deployment | null {
  const r = db().prepare("SELECT * FROM deployments WHERE app_id = ? AND id = ?").get(app.id, id);
  return r ? toDeployment(DeploymentRow.parse(r)) : null;
}

export function currentDeployment(app: App): Deployment | null {
  return app.currentDeployment ? findDeployment(app, app.currentDeployment) : null;
}

export function activeDeployment(app: App): Deployment | null {
  const r = db()
    .prepare("SELECT * FROM deployments WHERE app_id = ? AND status IN ('queued','building','starting') ORDER BY id DESC LIMIT 1")
    .get(app.id);
  return r ? toDeployment(DeploymentRow.parse(r)) : null;
}

export async function appState(app: App) {
  const live = currentDeployment(app);
  return live?.container ? containerState(live.container) : null;
}

export function appUrl(app: App, live: Deployment | null): string | null {
  if (app.domain && env().BASTION_PROXY_DIR) return `https://${app.domain}`;
  return live?.hostPort ? `http://127.0.0.1:${live.hostPort}` : null;
}

// --- Create / update / delete --------------------------------------------------------------------

export function createApp(input: z.infer<typeof CreateApp>, actor: { username: string }): App {
  if (findApp(input.name)) throw new Error("An app with that name already exists");
  db()
    .prepare(
      `INSERT INTO apps (name, source, repo_url, branch, root_dir, image, port, install_command, build_command,
         start_command, domain, memory_mb, cpus, created_at, created_by, framework)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.name,
      input.source,
      input.source === "git" ? (input.repoUrl ?? null) : null,
      input.source === "git" ? (input.branch ?? null) : null,
      input.source === "git" ? (input.rootDir ?? null) : null,
      input.source === "image" ? (input.image ?? null) : null,
      input.port ?? null,
      input.installCommand ?? null,
      input.buildCommand ?? null,
      input.startCommand ?? null,
      defaultDomain(input.name),
      input.memoryMb,
      input.cpus,
      Date.now(),
      actor.username,
      input.framework ?? null,
    );
  const app = findApp(input.name);
  if (!app) throw new Error("App was not saved");
  return app;
}

// Domains are managed on their own (see domains.ts): settings never touch them.
export function updateApp(app: App, input: z.infer<typeof UpdateApp>): void {
  db()
    .prepare(
      `UPDATE apps SET branch = ?, root_dir = ?, image = ?, port = ?, install_command = ?, build_command = ?,
         start_command = ?, memory_mb = ?, cpus = ? WHERE id = ?`,
    )
    .run(
      app.source === "git" ? (input.branch ?? null) : null,
      app.source === "git" ? (input.rootDir ?? null) : null,
      app.source === "image" ? (input.image ?? app.image) : null,
      input.port ?? null,
      input.installCommand ?? null,
      input.buildCommand ?? null,
      input.startCommand ?? null,
      input.memoryMb,
      input.cpus,
      app.id,
    );
}

export async function deleteApp(app: App): Promise<void> {
  const deployments = db()
    .prepare("SELECT * FROM deployments WHERE app_id = ?")
    .all(app.id)
    .map((r) => toDeployment(DeploymentRow.parse(r)));
  for (const d of deployments) {
    if (d.container) await docker(["rm", "-f", d.container], { timeoutMs: 60_000 });
  }
  if (app.source === "git") {
    for (const tag of new Set(deployments.map((d) => d.imageTag).filter((t): t is string => !!t))) {
      await docker(["rmi", "-f", tag], { timeoutMs: 60_000 });
    }
  }
  await unrouteApp(app.name);
  db().prepare("DELETE FROM domains WHERE app_id = ?").run(app.id);
  for (const d of deployments) rmSync(logPath(d.id), { force: true });
  db().prepare("DELETE FROM apps WHERE id = ?").run(app.id);
}

export async function appAction(app: App, action: "start" | "stop" | "restart"): Promise<void> {
  const live = currentDeployment(app);
  if (!live?.container) throw new Error("This app has no live deployment yet");
  const r = await docker([action, live.container], { timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${action} failed`);
}

export async function appLogs(app: App, lines = 200): Promise<string> {
  const live = currentDeployment(app);
  if (!live?.container) return "";
  const r = await docker(["logs", "--tail", String(lines), "--timestamps", live.container], { timeoutMs: 15_000 });
  return (r.stdout + r.stderr).slice(-100_000);
}

// --- Deploys -------------------------------------------------------------------------------------

function dataDir(sub: string): string {
  const dir = join(env().BASTION_DATA_DIR, sub);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export const logPath = (deploymentId: number) => join(dataDir("deploy-logs"), `${deploymentId}.log`);

export function deploymentLog(id: number): string {
  const path = logPath(id);
  if (!existsSync(path)) return "";
  const size = statSync(path).size;
  const text = readFileSync(path, "utf8");
  return size > 300_000 ? `…(earlier output trimmed)\n${text.slice(-300_000)}` : text;
}

type Global = { bastionDeployQueue?: Promise<unknown>; bastionDeployRecovered?: boolean };
const g = globalThis as unknown as Global;

/** A deploy that was running when the panel stopped can never finish; say so instead of spinning forever. */
function recoverInterrupted(): void {
  if (g.bastionDeployRecovered) return;
  g.bastionDeployRecovered = true;
  db()
    .prepare(
      "UPDATE deployments SET status = 'failed', error = 'The panel restarted during this deploy', finished_at = ? WHERE status IN ('queued','building','starting')",
    )
    .run(Date.now());
}

function setStatus(id: number, status: Deployment["status"], fields: Partial<Record<string, string | number | null>> = {}) {
  const sets = ["status = ?", ...Object.keys(fields).map((k) => `${k} = ?`)];
  const finished = ["live", "failed", "superseded", "cancelled"].includes(status);
  if (finished) sets.push("finished_at = ?");
  db()
    .prepare(`UPDATE deployments SET ${sets.join(", ")} WHERE id = ?`)
    .run(status, ...Object.values(fields).map((v) => v ?? null), ...(finished ? [Date.now()] : []), id);
}

/**
 * Queues a deploy. Builds run one at a time so two big builds can't starve the server's memory.
 * With `from`, it re-runs an earlier deployment's image (a rollback) and skips the build.
 */
/** A database created alongside the app may still be starting; the app would crash without it. */
async function waitForLinkedDatabases(vars: Record<string, string>, say: (line: string) => void): Promise<void> {
  const values = Object.values(vars);
  const linked = listDatabases().filter((d) => values.some((v) => v === d.container || v.includes(`@${d.container}:`)));
  for (const d of linked) {
    const deadline = Date.now() + 4 * 60_000;
    let told = false;
    for (;;) {
      const state = await databaseState(d);
      if (state?.health === "healthy") break;
      if (Date.now() > deadline) {
        say(`${d.name} still isn't ready; starting the app anyway.`);
        break;
      }
      if (!told) say(`Waiting for the database ${d.name} to be ready…`);
      told = true;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

export const InspectRepo = z.object({
  name: z.string().trim().toLowerCase().max(32).optional(),
  repoUrl: RepoUrl,
  branch: optional(Branch),
  rootDir: optional(RootDir),
});

let inspecting = 0;

/**
 * A quick look at the repository before the first deploy: what it is, and which variables its
 * .env.example expects, so they can be filled in before anything crashes for want of them.
 */
export async function inspectRepo(input: z.infer<typeof InspectRepo>) {
  if (inspecting >= 2) throw new Error("Another repository is being checked. Try again in a moment.");
  inspecting++;
  const dir = join(dataDir("inspect"), randomBytes(6).toString("hex"));
  try {
    const args = ["clone", "--depth", "1", "--single-branch", "--no-tags"];
    if (input.branch) args.push("--branch", input.branch);
    args.push("--", input.repoUrl, dir);
    const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false" };
    const cloned = await run("git", args, { timeoutMs: 2 * 60_000, env: gitEnv });
    if (cloned.code !== 0) throw new Error("Couldn't read the repository. Is it public, and does the branch exist?");
    const context = resolve(dir, input.rootDir ?? ".");
    if (relative(dir, context).startsWith("..") || !existsSync(context)) {
      throw new Error(`The root directory "${input.rootDir}" doesn't exist in the repository`);
    }
    const tree = fsTree(context);
    const plan = detect(tree);
    const template = readEnvTemplate(tree);
    const domain = input.name ? defaultDomain(input.name) : null;
    const url = domain && env().BASTION_PROXY_DIR ? `https://${domain}` : null;
    return {
      framework: plan.framework,
      label: plan.label,
      port: plan.port,
      templateFile: template?.file ?? null,
      entries: productionEnv(plan.framework, template?.entries ?? [], url),
    };
  } finally {
    inspecting--;
    rmSync(dir, { recursive: true, force: true });
  }
}

export function queueDeploy(app: App, actor: { id: number; username: string }, ip: string, from?: Deployment): number {
  recoverInterrupted();
  if (activeDeployment(app)) throw new Error("A deploy is already in progress for this app");
  const r = db()
    .prepare(
      `INSERT INTO deployments (app_id, number, status, created_at, created_by)
       VALUES (?, (SELECT COALESCE(MAX(number), 0) + 1 FROM deployments WHERE app_id = ?), 'queued', ?, ?)`,
    )
    .run(app.id, app.id, Date.now(), actor.username);
  const id = Number(r.lastInsertRowid);
  // Write, not append: deleting the newest app frees its ids, and a stale log must not show through.
  writeFileSync(logPath(id), `Queued by ${actor.username} at ${new Date().toISOString()}\n`);
  const previous = g.bastionDeployQueue ?? Promise.resolve();
  g.bastionDeployQueue = previous.then(() => runDeploy(app.id, id, actor, ip, from)).catch(() => undefined);
  return id;
}

function fsTree(root: string): Tree {
  const inside = (p: string) => {
    const full = resolve(root, p);
    const rel = relative(root, full);
    return rel.startsWith("..") ? null : full;
  };
  return {
    has: (p) => {
      const full = inside(p);
      return !!full && existsSync(full);
    },
    read: (p) => {
      const full = inside(p);
      if (!full || !existsSync(full) || statSync(full).isDirectory() || statSync(full).size > 1_000_000) return null;
      return readFileSync(full, "utf8");
    },
    list: (p) => {
      const full = inside(p);
      if (!full || !existsSync(full) || !statSync(full).isDirectory()) return [];
      return readdirSync(full);
    },
  };
}

/** Waits until the new container answers HTTP on its port; any status code counts as up. */
async function waitAnswering(container: string, hostPort: number, say: (s: string) => void): Promise<void> {
  const deadline = Date.now() + 150_000;
  let announced = false;
  while (Date.now() < deadline) {
    const state = await containerState(container);
    if (state && !state.running) {
      const logs = await docker(["logs", "--tail", "40", container], { timeoutMs: 10_000 });
      throw new Error(`The app exited while starting. Its last output:\n${(logs.stdout + logs.stderr).trim()}`);
    }
    try {
      const res = await fetch(`http://127.0.0.1:${hostPort}/`, { signal: AbortSignal.timeout(3000), redirect: "manual" });
      say(`It answered with HTTP ${res.status}.`);
      return;
    } catch {
      if (!announced) say("Waiting for the app to answer…");
      announced = true;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("It didn't answer within 150 seconds. Check that the port setting matches the port your app listens on.");
}

async function runDeploy(
  appId: number,
  id: number,
  actor: { id: number; username: string },
  ip: string,
  from?: Deployment,
): Promise<void> {
  const log = logPath(id);
  const say = (line: string) => appendFileSync(log, `\n▸ ${line}\n`);
  const row = db().prepare("SELECT * FROM apps WHERE id = ?").get(appId);
  if (!row) return;
  const app = toApp(AppRow.parse(row));
  const container = `bastion-app-${app.name}-${id}`;
  const buildDir = join(dataDir("builds"), `${app.name}-${id}`);
  let started = false;
  let envFile: string | null = null;

  try {
    setStatus(id, "building");
    let imageTag: string;
    let framework: string | null = null;
    let commit: string | null = null;
    let detectedPort: number | null = null;

    if (from) {
      if (!from.imageTag) throw new Error("That deployment has no image to roll back to");
      const exists = await docker(["image", "inspect", from.imageTag], { timeoutMs: 15_000 });
      if (exists.code !== 0) throw new Error("That deployment's image has been cleaned up. Deploy again instead.");
      say(`Rolling back to deployment #${from.number} (${from.imageTag}).`);
      imageTag = from.imageTag;
      framework = from.framework;
      commit = from.commitSha;
      detectedPort = from.appPort;
    } else if (app.source === "image") {
      imageTag = app.image ?? "";
      say(`Pulling ${imageTag}…`);
      const code = await runLogged("docker", ["pull", imageTag], log, { timeoutMs: 15 * 60_000 });
      if (code !== 0) throw new Error(`Couldn't pull ${imageTag}. Check the name and that the image is public.`);
      detectedPort = await exposedPort(imageTag);
    } else {
      rmSync(buildDir, { recursive: true, force: true });
      say(`Cloning ${app.repoUrl}${app.branch ? ` (${app.branch})` : ""}…`);
      const cloneArgs = ["clone", "--depth", "1", "--single-branch", "--recurse-submodules", "--shallow-submodules"];
      if (app.branch) cloneArgs.push("--branch", app.branch);
      cloneArgs.push("--", app.repoUrl ?? "", buildDir);
      const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false" };
      const cloned = await runLogged("git", cloneArgs, log, { timeoutMs: 5 * 60_000, env: gitEnv });
      if (cloned !== 0) throw new Error("Couldn't clone the repository. Is it public, and does the branch exist?");
      const head = await run("git", ["-C", buildDir, "rev-parse", "HEAD"], { timeoutMs: 10_000 });
      commit = head.code === 0 ? head.stdout.trim() : null;
      const context = resolve(buildDir, app.rootDir ?? ".");
      if (relative(buildDir, context).startsWith("..") || !existsSync(context)) {
        throw new Error(`The root directory "${app.rootDir}" doesn't exist in the repository`);
      }
      const plan = detect(fsTree(context), {
        install: app.installCommand,
        build: app.buildCommand,
        start: app.startCommand,
      });
      framework = plan.framework;
      detectedPort = plan.port;
      say(`Detected ${plan.label}. It listens on port ${app.port ?? plan.port}.`);
      for (const note of plan.notes) say(note);
      const template = readEnvTemplate(fsTree(context));
      db().prepare("UPDATE apps SET env_template = ? WHERE id = ?").run(template ? JSON.stringify(template) : null, app.id);
      let dockerfile = join(context, "Dockerfile");
      if (plan.dockerfile) {
        dockerfile = join(context, "Dockerfile.bastion");
        writeFileSync(dockerfile, `${plan.dockerfile}\n`);
        for (const [name, content] of Object.entries(plan.files ?? {})) writeFileSync(join(context, name), content);
        if (!existsSync(join(context, ".dockerignore"))) writeFileSync(join(context, ".dockerignore"), DOCKERIGNORE);
        appendFileSync(log, `\nGenerated Dockerfile:\n${plan.dockerfile}\n`);
        // Browser-facing variables (NEXT_PUBLIC_*, VITE_*…) are compiled into the bundle, so the
        // build needs them. Only those: they end up public anyway. Secrets stay runtime-only.
        const publicVars = Object.entries(expandRefs(getEnv(app))).filter(([k]) => isPublicKey(k));
        if (publicVars.length) {
          const lines = publicVars.map(([k, v]) => `${k}=${JSON.stringify(v.replace(/\r?\n/g, " "))}`);
          writeFileSync(join(context, ".env.production.local"), `${lines.join("\n")}\n`);
          say(`Passed ${publicVars.length} public variable${publicVars.length === 1 ? "" : "s"} to the build: ${publicVars.map(([k]) => k).join(", ")}.`);
        }
      }
      imageTag = `bastion-app-${app.name}:${id}`;
      say("Building…");
      const built = await runLogged(
        "docker",
        ["build", "--progress=plain", "--label", MANAGED_LABEL, "-t", imageTag, "-f", dockerfile, context],
        log,
        { timeoutMs: 30 * 60_000 },
      );
      if (built !== 0) throw new Error("The build failed. The output above shows why.");
    }

    // Laravel refuses to boot without an APP_KEY; make one the first time so the deploy just works.
    const vars = getEnv(app);
    if (framework === "laravel") {
      let filled = false;
      if (!vars.APP_KEY) {
        vars.APP_KEY = `base64:${randomBytes(32).toString("base64")}`;
        say("Generated an APP_KEY and saved it in the app's environment.");
        filled = true;
      }
      const url = appUrl(app, null);
      if (!vars.APP_URL && url?.startsWith("https://")) {
        vars.APP_URL = url;
        filled = true;
      }
      if (filled) setEnv(app, vars, { touch: false });
      if (!vars.DB_CONNECTION || vars.DB_CONNECTION === "sqlite") {
        say("No database connected: Laravel will use SQLite inside the container, which is wiped on every deploy. Connect a database under Environment variables to keep data.");
      }
    }
    // Linked before the framework was known: rewrite the mail keys in the names it actually reads.
    if (app.mailLinked && framework !== app.framework) {
      const smtp = smtpConfig();
      if (smtp) {
        Object.assign(vars, mailVars(framework, smtp, app.envTemplate?.entries.map(([k]) => k) ?? []));
        setEnv(app, vars, { touch: false });
      }
    }
    if (framework === "codeigniter") {
      const url = appUrl(app, null);
      if (!vars.app_baseURL && url?.startsWith("https://")) {
        vars.app_baseURL = ciBaseUrl(url);
        setEnv(app, vars, { touch: false });
        say(`Set app_baseURL to ${vars.app_baseURL}.`);
      }
    }
    await waitForLinkedDatabases(vars, say);

    setStatus(id, "starting", { image_tag: imageTag, framework, commit_sha: commit });
    db().prepare("UPDATE apps SET framework = ? WHERE id = ?").run(framework, app.id);
    const port = app.port ?? detectedPort ?? (app.source === "image" ? 80 : 3000);
    const takenRows = db()
      .prepare("SELECT host_port FROM deployments WHERE host_port IS NOT NULL AND status IN ('starting','live')")
      .all() as { host_port: number }[];
    const hostPort = await freePort(APP_PORT_RANGE[0], APP_PORT_RANGE[1], new Set(takenRows.map((r) => r.host_port)));
    setStatus(id, "starting", { host_port: hostPort, app_port: port, container });

    // Values go through a private file that is deleted right after `docker run`, never through argv.
    envFile = join(dataDir("builds"), `env-${id}`);
    const lines = Object.entries(expandRefs({ PORT: String(port), ...vars })).map(([k, v]) => `${k}=${v.replace(/\r?\n/g, " ")}`);
    writeFileSync(envFile, `${lines.join("\n")}\n`, { mode: 0o600 });
    chmodSync(envFile, 0o600);

    await ensureNetwork();
    say(`Starting the new version on 127.0.0.1:${hostPort}…`);
    const runArgs = [
      "run",
      "-d",
      "--name",
      container,
      "--network",
      NETWORK,
      "--network-alias",
      app.name,
      "--restart",
      "unless-stopped",
      "--memory",
      `${app.memoryMb}m`,
      "--cpus",
      String(app.cpus),
      "--pids-limit",
      "1024",
      "--security-opt",
      "no-new-privileges",
      "--label",
      MANAGED_LABEL,
      "--label",
      "dev.bastion.kind=app",
      "--label",
      `dev.bastion.name=${app.name}`,
      "-p",
      `127.0.0.1:${hostPort}:${port}`,
      "--env-file",
      envFile,
      imageTag,
    ];
    const ran = await docker(runArgs, { timeoutMs: 120_000 });
    rmSync(envFile, { force: true });
    envFile = null;
    if (ran.code !== 0) throw new Error(ran.stderr.trim() || "docker run failed");
    started = true;
    await waitAnswering(container, hostPort, say);

    const route = await routeApp(appRoutes(app), hostPort);
    const old = currentDeployment(toApp(AppRow.parse(db().prepare("SELECT * FROM apps WHERE id = ?").get(appId))));
    db().prepare("UPDATE apps SET current_deployment = ? WHERE id = ?").run(id, app.id);
    setStatus(id, "live");
    if (old && old.id !== id) {
      setStatus(old.id, "superseded");
      if (old.container) await docker(["rm", "-f", old.container], { timeoutMs: 60_000 });
      say(`Traffic moved to the new version; the previous one (#${old.number}) was stopped.`);
    }
    say(`Live${route.url ? ` at ${route.url}` : ""}.`);
    audit({ actor, ip, action: "app.deployed", target: app.name, detail: { deployment: id, framework, commit } });
    if (app.source === "git") await pruneImages(app);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    say(`Deploy failed: ${message}`);
    setStatus(id, "failed", { error: message.slice(0, 2000) });
    if (started) await docker(["rm", "-f", container], { timeoutMs: 60_000 });
    audit({ actor, ip, action: "app.deploy_failed", target: app.name, detail: { deployment: id }, ok: false });
  } finally {
    if (envFile) rmSync(envFile, { force: true });
    rmSync(buildDir, { recursive: true, force: true });
  }
}

/** The first port the image declares with EXPOSE, so `nginx` or `ghcr.io/...` just works. */
async function exposedPort(image: string): Promise<number | null> {
  const r = await docker(["image", "inspect", "--format", "{{json .Config.ExposedPorts}}", image], { timeoutMs: 15_000 });
  if (r.code !== 0) return null;
  try {
    const ports = Object.keys((JSON.parse(r.stdout) as Record<string, unknown> | null) ?? {});
    const tcp = ports.map((p) => Number.parseInt(p, 10)).filter((n) => Number.isInteger(n) && n > 0);
    return tcp[0] ?? null;
  } catch {
    return null;
  }
}

/** Keeps the newest few images for rollbacks and removes older ones so builds don't fill the disk. */
async function pruneImages(app: App): Promise<void> {
  const rows = db()
    .prepare(
      "SELECT id, image_tag FROM deployments WHERE app_id = ? AND image_tag IS NOT NULL AND status IN ('live','superseded') ORDER BY id DESC",
    )
    .all(app.id) as { id: number; image_tag: string }[];
  for (const r of rows.slice(KEEP_IMAGES)) {
    await docker(["rmi", r.image_tag], { timeoutMs: 60_000 });
    db().prepare("UPDATE deployments SET image_tag = NULL WHERE id = ?").run(r.id);
  }
}

/** Moves a live app to its (possibly new) domain right away instead of waiting for a deploy. */
export async function rerouteApp(app: App): Promise<void> {
  const live = currentDeployment(app);
  if (!live?.hostPort) return;
  await routeApp(appRoutes(app), live.hostPort);
}
