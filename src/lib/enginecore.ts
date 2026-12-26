// Pure client for the deployment engine (a Coolify instance bound to 127.0.0.1). Bastion's own
// login, roles and audit log sit in front; the engine is never reachable from the browser.
// Fetch is injected so this is testable without a network.
import { z } from "zod";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type EngineConfig = { baseUrl: string; token: string; timeoutMs?: number };

export class EngineError extends Error {
  readonly status: number;
  readonly path: string;
  constructor(message: string, status: number, path: string) {
    super(message);
    this.name = "EngineError";
    this.status = status;
    this.path = path;
  }
}

// The engine returns dozens of fields per object; we validate the ones the panel relies on and
// keep the rest, so a new engine version adding fields never breaks a page.
export const Server = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  ip: z.string(),
  description: z.string().nullable().optional(),
  user: z.string().nullable().optional(),
  port: z.number().nullable().optional(),
  is_reachable: z.boolean().nullable().optional(),
  is_usable: z.boolean().nullable().optional(),
  is_coolify_host: z.boolean().nullable().optional(),
  private_key_uuid: z.string().nullable().optional(),
  settings: z
    .looseObject({
      is_reachable: z.boolean().nullable().optional(),
      is_usable: z.boolean().nullable().optional(),
      is_build_server: z.boolean().nullable().optional(),
      concurrent_builds: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type EngineServer = z.infer<typeof Server>;

export const ServerResource = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  type: z.string().optional(),
  status: z.string().nullable().optional(),
});

export const DockerCleanup = z.looseObject({
  docker_cleanup_frequency: z.string().nullable().optional(),
  docker_cleanup_threshold: z.number().nullable().optional(),
  force_docker_cleanup: z.boolean().nullable().optional(),
  delete_unused_volumes: z.boolean().nullable().optional(),
  delete_unused_networks: z.boolean().nullable().optional(),
});

export const Project = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  environments: z.array(z.looseObject({ uuid: z.string(), name: z.string() })).optional(),
});

export const BUILD_PACKS = ["nixpacks", "railpack", "dockerfile", "static", "dockercompose"] as const;

export const Application = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  fqdn: z.string().nullable().optional(),
  status: z.string().optional(),
  build_pack: z.string().nullable().optional(),
  git_repository: z.string().nullable().optional(),
  git_branch: z.string().nullable().optional(),
  docker_registry_image_name: z.string().nullable().optional(),
  docker_registry_image_tag: z.string().nullable().optional(),
  ports_exposes: z.string().nullable().optional(),
  base_directory: z.string().nullable().optional(),
  publish_directory: z.string().nullable().optional(),
  install_command: z.string().nullable().optional(),
  build_command: z.string().nullable().optional(),
  start_command: z.string().nullable().optional(),
  health_check_path: z.string().nullable().optional(),
  health_check_enabled: z.boolean().nullable().optional(),
  created_at: z.string().optional(),
});
export type Application = z.infer<typeof Application>;

export const Database = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  status: z.string().optional(),
  database_type: z.string().optional(),
  image: z.string().optional(),
  is_public: z.boolean().nullable().optional(),
  public_port: z.number().nullable().optional(),
  internal_db_url: z.string().nullable().optional(),
  external_db_url: z.string().nullable().optional(),
  limits_memory: z.string().nullable().optional(),
  created_at: z.string().optional(),
});
export type EngineDatabase = z.infer<typeof Database>;

export const BackupExecution = z.looseObject({
  uuid: z.string(),
  status: z.string(),
  filename: z.string().nullable().optional(),
  size: z.number().nullable().optional(),
  message: z.string().nullable().optional(),
  created_at: z.string().optional(),
  finished_at: z.string().nullable().optional(),
});
export type BackupExecution = z.infer<typeof BackupExecution>;

export const BackupSchedule = z.looseObject({
  uuid: z.string(),
  enabled: z.boolean(),
  frequency: z.string(),
  database_backup_retention_amount_locally: z.number().nullable().optional(),
  last_execution_at: z.string().nullable().optional(),
  executions: z.array(BackupExecution).optional(),
});
export type BackupSchedule = z.infer<typeof BackupSchedule>;

export const ImportStatus = z.looseObject({
  id: z.number(),
  status: z.string(),
  output: z.string().nullable().optional(),
  exit_code: z.number().nullable().optional(),
  finished_at: z.string().nullable().optional(),
});
export const ServiceComponent = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  human_name: z.string().nullable().optional(),
  fqdn: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  image: z.string().nullable().optional(),
  status: z.string().optional(),
  exclude_from_status: z.boolean().optional(),
});
export type ServiceComponent = z.infer<typeof ServiceComponent>;

export const Service = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  status: z.string().optional(),
  service_type: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  created_at: z.string().optional(),
  applications: z.array(ServiceComponent).optional(),
  databases: z.array(ServiceComponent).optional(),
});
export type EngineService = z.infer<typeof Service>;

export const Deployment = z.looseObject({
  deployment_uuid: z.string(),
  status: z.string(),
  commit: z.string().nullable().optional(),
  commit_message: z.string().nullable().optional(),
  created_at: z.string().optional(),
  finished_at: z.string().nullable().optional(),
  rollback: z.boolean().optional(),
  force_rebuild: z.boolean().optional(),
  logs: z.string().nullable().optional(),
});
export type Deployment = z.infer<typeof Deployment>;

export const EnvVar = z.looseObject({
  uuid: z.string(),
  key: z.string(),
  value: z.string().nullable().optional(),
  is_preview: z.boolean().optional(),
  is_buildtime: z.boolean().optional(),
  is_runtime: z.boolean().optional(),
});
export type EnvVar = z.infer<typeof EnvVar>;

const Created = z.looseObject({ uuid: z.string() });
const DeployResult = z.looseObject({
  deployments: z
    .array(z.looseObject({ message: z.string().optional(), deployment_uuid: z.string().optional() }))
    .default([]),
});
const ErrorBody = z.looseObject({ message: z.string().optional(), errors: z.record(z.string(), z.array(z.string())).optional() });

/** Engine status strings look like "running:healthy" or "exited:unhealthy"; the panel wants one word. */
export function statusWord(status: string | undefined): "running" | "stopped" | "starting" | "unhealthy" | "unknown" {
  if (!status) return "unknown";
  const [state, health] = status.split(":");
  if (state === "running") return health === "unhealthy" ? "unhealthy" : "running";
  if (state === "starting" || state === "restarting") return "starting";
  if (state === "exited" || state === "stopped") return "stopped";
  return "unknown";
}

export const ACTIVE_DEPLOY = new Set(["queued", "in_progress"]);

export type LogLine = { at: string; text: string; stream: "out" | "err"; command: boolean };

/** A deployment's log arrives as a JSON string of entries; hidden entries are engine plumbing. */
export function parseDeployLog(raw: string | null | undefined): LogLine[] {
  if (!raw) return [];
  let entries: unknown;
  try {
    entries = JSON.parse(raw);
  } catch {
    return [];
  }
  const Entry = z.looseObject({
    output: z.string().nullable().optional(),
    command: z.string().nullable().optional(),
    type: z.string().optional(),
    timestamp: z.string().optional(),
    hidden: z.boolean().optional(),
  });
  const list = z.array(Entry).safeParse(entries);
  if (!list.success) return [];
  return list.data
    .filter((e) => !e.hidden && (e.output ?? "").trim() !== "")
    .map((e) => ({
      at: e.timestamp ?? "",
      text: (e.output ?? "").replace(/\s+$/, ""),
      stream: e.type === "stderr" ? "err" : "out",
      command: !!e.command,
    }));
}

/**
 * The engine's proxy sits behind Caddy, which does TLS. So the engine must store plain http://
 * addresses, or its proxy would redirect to https and loop back through Caddy.
 */
/**
 * On this server Caddy terminates TLS in front of the engine's proxy, so addresses are stored as
 * http:// (https would make the proxy redirect back to Caddy forever). Other servers run their own
 * proxy, which only gets certificates for https:// addresses.
 */
export function toEngineDomains(hosts: string[], secure = false): string {
  return hosts.map((h) => `${secure ? "https" : "http"}://${h}`).join(",");
}

/** Only the plain http:// addresses: the ones this server's Caddy fronts. */
export function localEngineHosts(fqdn: string | null | undefined): string[] {
  return (fqdn ?? "")
    .split(",")
    .map((d) => d.trim())
    .filter((d) => /^http:\/\//i.test(d))
    .flatMap((d) => fromEngineDomains(d));
}

/** 203.0.113.7 → 203-0-113-7.sslip.io, a name that resolves to the server with no DNS setup. */
export function sslipDomain(ip: string): string | null {
  return /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(ip) ? `${ip.replace(/\./g, "-")}.sslip.io` : null;
}

export function fromEngineDomains(fqdn: string | null | undefined): string[] {
  if (!fqdn) return [];
  return fqdn
    .split(",")
    .map((d) => d.trim().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").toLowerCase())
    .filter(Boolean);
}

export const GithubApp = z.looseObject({
  id: z.number(),
  uuid: z.string(),
  name: z.string(),
  organization: z.string().nullable().optional(),
  html_url: z.string().optional(),
  app_id: z.number().nullable().optional(),
  installation_id: z.number().nullable().optional(),
  is_system_wide: z.boolean().optional(),
});
export type GithubApp = z.infer<typeof GithubApp>;

/** The engine ships a placeholder "Public GitHub" source with no app behind it; skip it. */
export const isRealGithubApp = (a: GithubApp) => !a.is_system_wide && typeof a.app_id === "number" && a.app_id > 0;

export const GithubRepo = z.looseObject({
  id: z.number(),
  name: z.string(),
  full_name: z.string(),
  private: z.boolean().optional(),
  default_branch: z.string().optional(),
});

export type TaskOwner = "applications" | "services";

export const ScheduledTask = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  command: z.string(),
  frequency: z.string(),
  container: z.string().nullable().optional(),
  timeout: z.number().nullable().optional(),
  enabled: z.boolean().optional(),
});
export type ScheduledTask = z.infer<typeof ScheduledTask>;

export const TaskRun = z.looseObject({
  uuid: z.string().optional(),
  status: z.string(),
  message: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  finished_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  duration: z.number().nullable().optional(),
});
export type TaskRun = z.infer<typeof TaskRun>;

export const CHANNELS = ["email", "discord", "slack", "telegram", "pushover", "webhook"] as const;
export type Channel = (typeof CHANNELS)[number];

export function createEngine(config: EngineConfig, fetchImpl: Fetch) {
  const base = config.baseUrl.replace(/\/+$/, "");
  const timeoutMs = config.timeoutMs ?? 20_000;

  async function call<T>(path: string, schema: z.ZodType<T>, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? timeoutMs);
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method: init.method ?? "GET",
        headers: {
          Authorization: `Bearer ${config.token}`,
          Accept: "application/json",
          ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (e) {
      // Never echo the request (it carries the token); say only what failed.
      const reason = e instanceof Error && e.name === "AbortError" ? "timed out" : "is not reachable";
      throw new EngineError(`The deployment engine ${reason}.`, 0, path);
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new EngineError(`The deployment engine sent a response that isn't JSON (HTTP ${res.status}).`, res.status, path);
    }
    if (!res.ok) {
      const body = ErrorBody.safeParse(json).data;
      const detail = body?.errors ? Object.values(body.errors).flat()[0] : undefined;
      const msg = detail ?? body?.message;
      throw new EngineError(msg ? msg : `The deployment engine refused the request (HTTP ${res.status}).`, res.status, path);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new EngineError("The deployment engine sent data in an unexpected shape.", res.status, path);
    return parsed.data;
  }

  const id = (uuid: string) => encodeURIComponent(uuid);
  type Kind = "applications" | "databases" | "services";

  return {
    version: () => call("/version", z.string()),
    servers: () => call("/servers", z.array(Server)),
    projects: () => call("/projects", z.array(Project)),
    project: (uuid: string) => call(`/projects/${id(uuid)}`, Project),
    createProject: (name: string, description: string) => call("/projects", Created, { method: "POST", body: { name, description } }),

    applications: () => call("/applications", z.array(Application)),
    application: (uuid: string) => call(`/applications/${id(uuid)}`, Application),
    createGitApp: (body: Record<string, unknown>) => call("/applications/public", Created, { method: "POST", body, timeoutMs: 90_000 }),
    createGithubService: (body: Record<string, unknown>) =>
      call("/applications/private-github-app", Created, { method: "POST", body, timeoutMs: 90_000 }),
    createDeployKeyService: (body: Record<string, unknown>) =>
      call("/applications/private-deploy-key", Created, { method: "POST", body, timeoutMs: 90_000 }),
    githubApps: () => call("/github-apps", z.array(GithubApp)),
    createGithubApp: (body: Record<string, unknown>) => call("/github-apps", z.looseObject({ id: z.number(), uuid: z.string() }), { method: "POST", body }),
    updateGithubApp: (appId: number, body: Record<string, unknown>) =>
      call(`/github-apps/${appId}`, z.unknown(), { method: "PATCH", body }),
    deleteGithubApp: (appId: number) => call(`/github-apps/${appId}`, z.unknown(), { method: "DELETE" }),
    githubRepos: (appId: number) =>
      call(`/github-apps/${appId}/repositories`, z.looseObject({ repositories: z.array(GithubRepo) }), { timeoutMs: 60_000 }),
    githubBranches: (appId: number, owner: string, repo: string) =>
      call(
        `/github-apps/${appId}/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
        z.looseObject({ branches: z.array(z.looseObject({ name: z.string() })) }),
        { timeoutMs: 30_000 },
      ),
    createImageApp: (body: Record<string, unknown>) => call("/applications/dockerimage", Created, { method: "POST", body, timeoutMs: 90_000 }),
    updateApp: (uuid: string, body: Record<string, unknown>) => call(`/applications/${id(uuid)}`, z.unknown(), { method: "PATCH", body }),
    deleteApp: (uuid: string) =>
      call(`/applications/${id(uuid)}?delete_configurations=true&delete_volumes=true&docker_cleanup=true&delete_connected_networks=true`, z.unknown(), {
        method: "DELETE",
      }),
    appLogs: (uuid: string, lines = 200) =>
      call(`/applications/${id(uuid)}/logs?lines=${lines}`, z.looseObject({ logs: z.string().nullable().optional() })).then((r) => r.logs ?? ""),

    envs: (uuid: string) =>
      call(`/applications/${id(uuid)}/envs`, z.array(EnvVar)).then((list) => list.filter((e) => !e.is_preview)),
    /** Creates the variable, or updates it when the key already exists. */
    async setEnv(uuid: string, key: string, value: string) {
      const existing = (await call(`/applications/${id(uuid)}/envs`, z.array(EnvVar))).some((e) => !e.is_preview && e.key === key);
      return call(`/applications/${id(uuid)}/envs`, z.unknown(), {
        method: existing ? "PATCH" : "POST",
        body: { key, value, is_preview: false },
      });
    },
    deleteEnv: (uuid: string, envUuid: string) => call(`/applications/${id(uuid)}/envs/${id(envUuid)}`, z.unknown(), { method: "DELETE" }),

    appDeployments: (uuid: string, take = 20) =>
      call(`/deployments/applications/${id(uuid)}?take=${take}`, z.looseObject({ deployments: z.array(Deployment) })).then((r) => r.deployments),
    deployment: (uuid: string) => call(`/deployments/${id(uuid)}`, Deployment),
    cancelDeployment: (uuid: string) => call(`/deployments/${id(uuid)}/cancel`, z.unknown(), { method: "POST" }),
    deploy: (uuid: string, force = false) =>
      call(`/deploy?uuid=${id(uuid)}${force ? "&force=true" : ""}`, DeployResult, { method: "POST" }),

    databases: () => call("/databases", z.array(Database)),
    database: (uuid: string) => call(`/databases/${id(uuid)}`, Database),
    createDatabase: (type: DbTypeSlug, body: Record<string, unknown>) =>
      call(`/databases/${DB_TYPES[type].endpoint}`, Created, { method: "POST", body, timeoutMs: 90_000 }),
    updateDatabase: (uuid: string, body: Record<string, unknown>) => call(`/databases/${id(uuid)}`, z.unknown(), { method: "PATCH", body }),
    deleteDatabase: (uuid: string, keepVolumes: boolean) =>
      call(
        `/databases/${id(uuid)}?delete_configurations=true&delete_volumes=${keepVolumes ? "false" : "true"}&docker_cleanup=true&delete_connected_networks=true`,
        z.unknown(),
        { method: "DELETE" },
      ),
    databaseLogs: (uuid: string, lines = 200) =>
      call(`/databases/${id(uuid)}/logs?lines=${lines}`, z.looseObject({ logs: z.string().nullable().optional() })).then((r) => r.logs ?? ""),

    backups: (uuid: string) => call(`/databases/${id(uuid)}/backups`, z.array(BackupSchedule)),
    createBackup: (uuid: string, body: Record<string, unknown>) =>
      call(`/databases/${id(uuid)}/backups`, Created, { method: "POST", body }),
    updateBackup: (uuid: string, backup: string, body: Record<string, unknown>) =>
      call(`/databases/${id(uuid)}/backups/${id(backup)}`, z.unknown(), { method: "PATCH", body }),
    deleteBackup: (uuid: string, backup: string) =>
      call(`/databases/${id(uuid)}/backups/${id(backup)}?delete_s3=false`, z.unknown(), { method: "DELETE" }),
    backupExecutions: (uuid: string, backup: string) =>
      call(`/databases/${id(uuid)}/backups/${id(backup)}/executions`, z.looseObject({ executions: z.array(BackupExecution) })).then(
        (r) => r.executions,
      ),
    deleteExecution: (uuid: string, backup: string, execution: string) =>
      call(`/databases/${id(uuid)}/backups/${id(backup)}/executions/${id(execution)}`, z.unknown(), { method: "DELETE" }),
    /** Restores a dump that is already on the server, from a backup or from an upload Bastion stored. */
    importFromServer: (uuid: string, path: string, options: { replaceExisting?: boolean } = {}) =>
      call(`/databases/${id(uuid)}/imports`, z.looseObject({ id: z.number().optional(), activity_id: z.number().optional() }), {
        method: "POST",
        body: { source: "server", path, replace_existing: options.replaceExisting ?? false },
      }).then((r) => {
        const activity = r.activity_id ?? r.id;
        if (activity === undefined) throw new EngineError("The deployment engine didn't say which restore it started.", 200, "/imports");
        return activity;
      }),
    importStatus: (uuid: string, activity: number) => call(`/databases/${id(uuid)}/imports/${activity}`, ImportStatus),
    services: () => call("/services", z.array(Service)),
    tasks: (kind: TaskOwner, uuid: string) => call(`/${kind}/${id(uuid)}/scheduled-tasks`, z.array(ScheduledTask)),
    createTask: (kind: TaskOwner, uuid: string, body: Record<string, unknown>) =>
      call(`/${kind}/${id(uuid)}/scheduled-tasks`, Created, { method: "POST", body }),
    updateTask: (kind: TaskOwner, uuid: string, task: string, body: Record<string, unknown>) =>
      call(`/${kind}/${id(uuid)}/scheduled-tasks/${id(task)}`, z.unknown(), { method: "PATCH", body }),
    deleteTask: (kind: TaskOwner, uuid: string, task: string) =>
      call(`/${kind}/${id(uuid)}/scheduled-tasks/${id(task)}`, z.unknown(), { method: "DELETE" }),
    taskRuns: (kind: TaskOwner, uuid: string, task: string) =>
      call(`/${kind}/${id(uuid)}/scheduled-tasks/${id(task)}/executions`, z.array(TaskRun)),
    runTask: (kind: TaskOwner, uuid: string, task: string) =>
      call(`/${kind}/${id(uuid)}/scheduled-tasks/${id(task)}/execute`, z.unknown(), { method: "POST" }),
    channel: (channel: Channel) => call(`/notifications/${channel}`, z.record(z.string(), z.unknown())),
    updateChannel: (channel: Channel, body: Record<string, unknown>) =>
      call(`/notifications/${channel}`, z.unknown(), { method: "PATCH", body }),
    server: (uuid: string) => call(`/servers/${id(uuid)}`, Server),
    createServer: (body: Record<string, unknown>) => call("/servers", Created, { method: "POST", body }),
    updateServer: (uuid: string, body: Record<string, unknown>) => call(`/servers/${id(uuid)}`, z.unknown(), { method: "PATCH", body }),
    deleteServer: (uuid: string) => call(`/servers/${id(uuid)}`, z.unknown(), { method: "DELETE" }),
    validateServer: (uuid: string, install: boolean) =>
      call(`/servers/${id(uuid)}/validate`, z.unknown(), { method: "POST", body: { install } }),
    resetHostKey: (uuid: string) => call(`/servers/${id(uuid)}/host-key/reset`, z.unknown(), { method: "POST" }),
    serverResources: (uuid: string) => call(`/servers/${id(uuid)}/resources`, z.array(ServerResource)),
    restartProxy: (uuid: string) => call(`/servers/${id(uuid)}/proxy/restart`, z.unknown(), { method: "POST" }),
    dockerCleanup: (uuid: string) => call(`/servers/${id(uuid)}/docker-cleanup`, DockerCleanup),
    updateDockerCleanup: (uuid: string, body: Record<string, unknown>) =>
      call(`/servers/${id(uuid)}/docker-cleanup`, z.unknown(), { method: "PATCH", body }),
    runDockerCleanup: (uuid: string) => call(`/servers/${id(uuid)}/docker-cleanup/run`, z.unknown(), { method: "POST" }),
    createKey: (name: string, privateKey: string, description: string) =>
      call("/security/keys", Created, { method: "POST", body: { name, private_key: privateKey, description } }),
    /** Only the public half ever leaves this module. */
    publicKey: (uuid: string) =>
      call(`/security/keys/${id(uuid)}`, z.looseObject({ public_key: z.string().nullable().optional() })).then((k) => k.public_key ?? null),
    deleteKey: (uuid: string) => call(`/security/keys/${id(uuid)}`, z.unknown(), { method: "DELETE" }),
    renameKey: (uuid: string, name: string) => call(`/security/keys/${id(uuid)}`, z.unknown(), { method: "PATCH", body: { name } }),
    /** A key's private half, for the terminal's SSH login only. Never send it to the browser. */
    privateKey: (uuid: string) =>
      call(`/security/keys/${id(uuid)}`, z.looseObject({ private_key: z.string().nullable().optional() })).then((k) => k.private_key ?? null),
    /** Names and public halves only; the private keys the engine also returns are dropped here. */
    keys: () =>
      call("/security/keys", z.array(z.looseObject({ uuid: z.string(), name: z.string(), public_key: z.string().nullable().optional() }))).then(
        (list) => list.map((k) => ({ uuid: k.uuid, name: k.name, publicKey: k.public_key ?? null })),
      ),
    service: (uuid: string) => call(`/services/${id(uuid)}`, Service),
    createService: (body: Record<string, unknown>) => call("/services", Created, { method: "POST", body, timeoutMs: 90_000 }),
    updateServiceComponent: (uuid: string, component: string, body: Record<string, unknown>) =>
      call(`/services/${id(uuid)}/applications/${id(component)}`, z.unknown(), { method: "PATCH", body }),
    deleteService: (uuid: string, keepVolumes: boolean) =>
      call(
        `/services/${id(uuid)}?delete_configurations=true&delete_volumes=${keepVolumes ? "false" : "true"}&docker_cleanup=true&delete_connected_networks=true`,
        z.unknown(),
        { method: "DELETE" },
      ),
    serviceLogs: (uuid: string, component: string, kind: "applications" | "databases", lines = 200) =>
      call(
        `/services/${id(uuid)}/${kind}/${id(component)}/logs?lines=${lines}`,
        z.looseObject({ logs: z.string().nullable().optional() }),
      ).then((r) => r.logs ?? ""),
    serviceEnvs: (uuid: string) =>
      call(`/services/${id(uuid)}/envs`, z.array(EnvVar)).then((list) => list.filter((e) => !e.is_preview)),
    /** Creates the variable, or updates it when the key already exists. */
    async setServiceEnv(uuid: string, key: string, value: string) {
      const existing = (await call(`/services/${id(uuid)}/envs`, z.array(EnvVar))).some((e) => !e.is_preview && e.key === key);
      return call(`/services/${id(uuid)}/envs`, z.unknown(), { method: existing ? "PATCH" : "POST", body: { key, value } });
    },
    deleteServiceEnv: (uuid: string, envUuid: string) =>
      call(`/services/${id(uuid)}/envs/${id(envUuid)}`, z.unknown(), { method: "DELETE" }),
    start: (kind: Kind, uuid: string) => call(`/${kind}/${id(uuid)}/start`, z.unknown(), { method: "POST" }),
    stop: (kind: Kind, uuid: string) => call(`/${kind}/${id(uuid)}/stop`, z.unknown(), { method: "POST" }),
    restart: (kind: Kind, uuid: string) => call(`/${kind}/${id(uuid)}/restart`, z.unknown(), { method: "POST" }),
  };
}

export type Engine = ReturnType<typeof createEngine>;

export type ServiceSettingsInput = Partial<
  Record<
    "branch" | "buildPack" | "port" | "baseDirectory" | "publishDirectory" | "installCommand" | "buildCommand" | "startCommand" | "healthCheckPath",
    string
  >
>;

export function settingsToEngine(s: ServiceSettingsInput): Record<string, unknown> {
  const map: [keyof typeof s, string][] = [
    ["branch", "git_branch"],
    ["buildPack", "build_pack"],
    ["port", "ports_exposes"],
    ["baseDirectory", "base_directory"],
    ["publishDirectory", "publish_directory"],
    ["installCommand", "install_command"],
    ["buildCommand", "build_command"],
    ["startCommand", "start_command"],
    ["healthCheckPath", "health_check_path"],
  ];
  const out: Record<string, unknown> = {};
  for (const [from, to] of map) {
    const v = s[from];
    if (v !== undefined) out[to] = v;
  }
  // The engine can't store an empty path, so "empty" just switches the check off.
  if (s.healthCheckPath === "") delete out.health_check_path;
  if (s.healthCheckPath !== undefined) out.health_check_enabled = s.healthCheckPath !== "";
  return out;
}

export type DbTypeSlug = "postgresql" | "mysql" | "mariadb" | "mongodb" | "redis" | "keydb" | "dragonfly" | "clickhouse";

type DbType = {
  label: string;
  blurb: string;
  endpoint: string;
  /** The engine's database_type for this kind. */
  engineType: string;
  /** Image choices, newest first; the first is the default. */
  images: string[];
  /** Which of Bastion's console/studio definitions fits, if any. */
  console: "postgres" | "mysql" | "mariadb" | "mongodb" | "redis" | null;
  studio: "postgres" | "mysql" | "mariadb" | "mongodb" | "redis" | null;
  backups: boolean;
  port: number;
};

export const DB_TYPES: Record<DbTypeSlug, DbType> = {
  postgresql: {
    label: "PostgreSQL",
    blurb: "The general-purpose SQL database. Best default for most apps.",
    endpoint: "postgresql",
    engineType: "standalone-postgresql",
    images: ["postgres:18-alpine", "postgres:17-alpine", "postgres:16-alpine", "postgres:15-alpine"],
    console: "postgres",
    studio: "postgres",
    backups: true,
    port: 5432,
  },
  mysql: {
    label: "MySQL",
    blurb: "The classic for Laravel, WordPress and PHP apps.",
    endpoint: "mysql",
    engineType: "standalone-mysql",
    images: ["mysql:8.4", "mysql:9.7", "mysql:8.0"],
    console: "mysql",
    studio: "mysql",
    backups: true,
    port: 3306,
  },
  mariadb: {
    label: "MariaDB",
    blurb: "The open MySQL fork; a drop-in for MySQL apps.",
    endpoint: "mariadb",
    engineType: "standalone-mariadb",
    images: ["mariadb:11.8", "mariadb:12.3", "mariadb:10.11"],
    console: "mariadb",
    studio: "mariadb",
    backups: true,
    port: 3306,
  },
  mongodb: {
    label: "MongoDB",
    blurb: "Document database for JSON-shaped data.",
    endpoint: "mongodb",
    engineType: "standalone-mongodb",
    images: ["mongo:8", "mongo:9", "mongo:7"],
    console: "mongodb",
    studio: "mongodb",
    backups: true,
    port: 27017,
  },
  redis: {
    label: "Redis",
    blurb: "In-memory store for caches, queues and sessions.",
    endpoint: "redis",
    engineType: "standalone-redis",
    images: ["redis:8", "redis:7.4"],
    console: "redis",
    studio: "redis",
    backups: false,
    port: 6379,
  },
  keydb: {
    label: "KeyDB",
    blurb: "Multithreaded Redis-compatible store.",
    endpoint: "keydb",
    engineType: "standalone-keydb",
    images: ["eqalpha/keydb:latest"],
    console: null,
    studio: "redis",
    backups: false,
    port: 6379,
  },
  dragonfly: {
    label: "Dragonfly",
    blurb: "Fast Redis-compatible store for heavy workloads.",
    endpoint: "dragonfly",
    engineType: "standalone-dragonfly",
    images: ["docker.dragonflydb.io/dragonflydb/dragonfly:latest"],
    console: null,
    studio: "redis",
    backups: false,
    port: 6379,
  },
  clickhouse: {
    label: "ClickHouse",
    blurb: "Column store for analytics over large tables.",
    endpoint: "clickhouse",
    engineType: "standalone-clickhouse",
    images: ["clickhouse/clickhouse-server:26.8", "clickhouse/clickhouse-server:25.11"],
    console: null,
    studio: null,
    backups: false,
    port: 9000,
  },
};

export const DB_TYPE_SLUGS = Object.keys(DB_TYPES) as DbTypeSlug[];

export function dbTypeOf(database: { database_type?: string | null }): DbTypeSlug | null {
  return DB_TYPE_SLUGS.find((t) => DB_TYPES[t].engineType === database.database_type) ?? null;
}

export type DbConnection = { host: string; port: number; username: string; password: string; dbName: string; url: string };

/** Splits the engine's connection URL into the parts consoles, studios and app variables need. */
export function parseConnection(url: string | null | undefined, fallbackPort: number): DbConnection | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : fallbackPort,
    username: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    // Redis URLs end in a database number, not a name.
    dbName: /^\d*$/.test(db) ? "" : db,
    url,
  };
}

/** Hides the password in a connection URL for display. */
export function maskConnectionUrl(url: string): string {
  return url.replace(/(\/\/[^:/@]*:)[^@]*@/, "$1••••••@");
}

/** Engine backups live under /data/coolify/backups; anything else isn't a backup we hand out. */
export function isEngineBackupPath(path: string): boolean {
  return /^\/data\/coolify\/backups\/databases\/[^/]+\/[^/]+\/[^/]+$/.test(path) && !path.split("/").includes("..");
}

export const BACKUP_FREQUENCIES = {
  hourly: { label: "Every hour", cron: "0 * * * *" },
  daily: { label: "Every day at 03:00", cron: "0 3 * * *" },
  weekly: { label: "Every Sunday at 03:00", cron: "0 3 * * 0" },
} as const;

/** A new database reads "exited" until the engine's start job runs; call that starting, not stopped. */
export function databaseWord(db: { status?: string; created_at?: string }, now = Date.now()) {
  const word = statusWord(db.status);
  const fresh = db.created_at ? now - Date.parse(db.created_at) < 3 * 60_000 : false;
  return word === "stopped" && fresh ? "starting" : word;
}


/** The engine keeps a component's internal port on its address ("http://host:3001"); keep it when renaming. */
export function componentPort(url: string | null | undefined): number | null {
  const first = (url ?? "").split(",")[0]?.trim();
  const m = /^https?:\/\/[^/:]+:(\d+)/.exec(first ?? "");
  return m ? Number(m[1]) : null;
}

/**
 * Readable addresses for a catalogue app's web components: the first gets <name>.<domain>, any
 * others <name>-<component>.<domain>. Components the engine gave no address aren't web-facing.
 */
export function planComponentHosts(
  name: string,
  domain: string,
  components: { uuid: string; name: string; fqdn?: string | null; url?: string | null }[],
  secure = false,
): { uuid: string; host: string; url: string }[] {
  const web = components.filter((c) => (c.fqdn ?? "").trim() !== "");
  return web.map((c, i) => {
    const slug = c.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    const host = i === 0 ? `${name}.${domain}` : `${name}-${slug}.${domain}`;
    const port = componentPort(c.url);
    return { uuid: c.uuid, host, url: `${secure ? "https" : "http"}://${host}${port ? `:${port}` : ""}` };
  });
}

/** Variables the engine derives from a component's address; the address card owns those. */
export const ADDRESS_VAR = /^SERVICE_(FQDN|URL)_/;

export type CatalogueEntry = {
  id: string;
  name: string;
  slogan: string;
  category: string;
  tags: string[];
  logo: string | null;
  docs: string | null;
  outdated: boolean;
};

const ACRONYMS = new Set(["ai", "api", "cms", "crm", "db", "erp", "git", "io", "llm", "mcp", "rss", "sql", "ui", "vpn"]);

/** "uptime-kuma" → "Uptime Kuma". The catalogue has ids only, no display names. */
export function catalogueName(id: string): string {
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

const TemplateEntry = z.looseObject({
  slogan: z.string().optional(),
  category: z.string().nullable().optional(),
  tags: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  logo: z.string().nullable().optional(),
  documentation: z.string().nullable().optional(),
  outdated: z.unknown().optional(),
});

export const LOGO_FILE = /^[a-z0-9][a-z0-9._-]{0,80}\.(svg|png|webp|jpe?g)$/i;

/** Parses the engine's template file into what the catalogue shows. Bad entries are skipped. */
export function parseCatalogue(raw: unknown): CatalogueEntry[] {
  if (!raw || typeof raw !== "object") return [];
  const out: CatalogueEntry[] = [];
  for (const [id, value] of Object.entries(raw)) {
    if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(id)) continue;
    const t = TemplateEntry.safeParse(value);
    if (!t.success) continue;
    const tags = Array.isArray(t.data.tags)
      ? t.data.tags
      : (t.data.tags ?? "").replace(/[[\]'"]/g, "").split(",").map((x) => x.trim()).filter(Boolean);
    const logo = (t.data.logo ?? "").replace(/^svgs\//, "");
    let docs: string | null = null;
    try {
      const u = new URL(t.data.documentation ?? "");
      if (u.protocol === "https:" || u.protocol === "http:") {
        u.searchParams.delete("utm_source");
        docs = u.toString();
      }
    } catch {}
    out.push({
      id,
      name: catalogueName(id),
      slogan: (t.data.slogan ?? "").trim(),
      category: (t.data.category ?? "other").split(",")[0].trim().toLowerCase() || "other",
      tags: tags.slice(0, 8),
      logo: LOGO_FILE.test(logo) ? logo : null,
      docs,
      outdated: !!t.data.outdated,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** "$KEY" or "${KEY}" becomes KEY's value, following up to a few hops; anything else is returned as is. */
export function resolveReference(value: string, vars: Map<string, string>): string {
  let current = value;
  for (let hop = 0; hop < 5; hop++) {
    const m = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(current.trim());
    const next = m ? vars.get(m[1]) : undefined;
    if (next === undefined) return current;
    current = next;
  }
  return current;
}

const WHITE = new Set(["#fff", "#ffffff", "white", "#fefefe", "#fdfdfd"]);
const PAINT = /((?:fill|stroke|stop-color)\s*[:=]\s*"?\s*)([#a-zA-Z0-9]+)/g;

/** Some logos are white-only (made for dark backgrounds) and vanish on the panel's light tiles; darken those. */
export function darkenWhiteSvg(svg: string): string {
  const colors = [...svg.matchAll(PAINT)]
    .map((m) => m[2].toLowerCase())
    .filter((c) => !["none", "currentcolor", "transparent", "url"].includes(c));
  if (colors.length === 0 || !colors.every((c) => WHITE.has(c))) return svg;
  return svg.replace(PAINT, (all, prefix: string, color: string) => (WHITE.has(color.toLowerCase()) ? `${prefix}#18181b` : all));
}

/** Which server a resource runs on, from the destination the engine attaches to it. */
export function serverOf(resource: unknown): string | null {
  const parsed = z
    .looseObject({ destination: z.looseObject({ server: z.looseObject({ uuid: z.string() }).nullable().optional() }).nullable().optional() })
    .safeParse(resource);
  return parsed.success ? (parsed.data.destination?.server?.uuid ?? null) : null;
}

/** The engine doesn't say which key a server uses, so Bastion names each key after its server. */
export const githubKeyName = (appId: number) => `bastion-github-${appId}`;
export const serverKeyName = (serverUuid: string) => `bastion-server-${serverUuid}`;

const PRESETS: Record<string, string> = {
  hourly: "0 * * * *",
  daily: "0 0 * * *",
  weekly: "0 0 * * 0",
  monthly: "0 0 1 * *",
};

const FIELD = /^(\*|\d{1,2}(-\d{1,2})?(,\d{1,2}(-\d{1,2})?)*)(\/\d{1,2})?$/;
const RANGES: [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

/** A preset word or a five-field cron line, as a cron line; null when it isn't one. */
export function normaliseSchedule(input: string): string | null {
  const text = input.trim().toLowerCase().replace(/^@/, "");
  if (PRESETS[text]) return PRESETS[text];
  const parts = text.split(/\s+/);
  if (parts.length !== 5) return null;
  for (const [i, part] of parts.entries()) {
    if (!FIELD.test(part)) return null;
    const [lo, hi] = RANGES[i] ?? [0, 0];
    const nums = part.replace(/\/\d+$/, "").split(/[-,]/).filter((n) => n !== "*").map(Number);
    if (nums.some((n) => n < lo || n > hi)) return null;
    const step = /\/(\d+)$/.exec(part);
    if (step && Number(step[1]) === 0) return null;
  }
  return parts.join(" ");
}

/** Plain words for the common schedules; anything else is shown as its cron line. */
export function describeSchedule(cron: string): string {
  const c = (PRESETS[cron.replace(/^@/, "")] ?? cron).trim();
  if (c === "* * * * *") return "Every minute";
  let m = /^\*\/(\d+) \* \* \* \*$/.exec(c);
  if (m) return `Every ${m[1]} minutes`;
  m = /^(\d+) \* \* \* \*$/.exec(c);
  if (m) return m[1] === "0" ? "Every hour" : `Every hour at :${m[1].padStart(2, "0")}`;
  m = /^0 \*\/(\d+) \* \* \*$/.exec(c);
  if (m) return `Every ${m[1]} hours`;
  const at = (h: string, mi: string) => `${h.padStart(2, "0")}:${mi.padStart(2, "0")} UTC`;
  m = /^(\d+) (\d+) \* \* \*$/.exec(c);
  if (m) return `Every day at ${at(m[2], m[1])}`;
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  m = /^(\d+) (\d+) \* \* (\d)$/.exec(c);
  if (m) return `Every ${DAYS[Number(m[3])]} at ${at(m[2], m[1])}`;
  m = /^(\d+) (\d+) (\d+) \* \*$/.exec(c);
  if (m) return `Monthly on day ${m[3]} at ${at(m[2], m[1])}`;
  return c;
}

/** What can trigger an alert, as one list for every channel. */
export const NOTIFY_EVENTS = [
  { id: "deployment_failure", label: "A deploy fails", on: true },
  { id: "deployment_success", label: "A deploy succeeds", on: false },
  { id: "status_change", label: "A service or database stops or comes back", on: true },
  { id: "restart_limit_reached", label: "A service keeps crashing and stops restarting", on: true },
  { id: "backup_failure", label: "A database backup fails", on: true },
  { id: "backup_success", label: "A database backup succeeds", on: false },
  { id: "scheduled_task_failure", label: "A scheduled task fails", on: true },
  { id: "scheduled_task_success", label: "A scheduled task succeeds", on: false },
  { id: "server_disk_usage", label: "A server's disk is filling up", on: true },
  { id: "server_unreachable", label: "A server can't be reached", on: true },
  { id: "server_reachable", label: "A server is reachable again", on: true },
  { id: "docker_cleanup_failure", label: "An image cleanup fails", on: false },
] as const;

export const eventKey = (event: string, channel: Channel) => `${event}_${channel}_notifications`;

/** The events turned on for a channel, read from its settings. */
export function enabledEvents(settings: Record<string, unknown>, channel: Channel): string[] {
  return NOTIFY_EVENTS.filter((e) => settings[eventKey(e.id, channel)] === true).map((e) => e.id);
}
