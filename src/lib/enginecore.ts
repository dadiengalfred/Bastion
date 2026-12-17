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

export const Database = z.looseObject({ uuid: z.string(), name: z.string(), status: z.string().optional() });
export const Service = z.looseObject({ uuid: z.string(), name: z.string(), status: z.string().optional() });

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
export function toEngineDomains(hosts: string[]): string {
  return hosts.map((h) => `http://${h}`).join(",");
}

export function fromEngineDomains(fqdn: string | null | undefined): string[] {
  if (!fqdn) return [];
  return fqdn
    .split(",")
    .map((d) => d.trim().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").toLowerCase())
    .filter(Boolean);
}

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
    services: () => call("/services", z.array(Service)),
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
