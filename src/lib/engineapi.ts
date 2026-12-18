import "server-only";
import { repoProblem } from "./sourcescore";
import { z } from "zod";
import { jsonError } from "./api";
import { Hostname } from "./domaincore";
import { BUILD_PACKS, EngineError } from "./enginecore";

export { settingsToEngine } from "./enginecore";

/** Engine failures become plain JSON errors; anything else is logged and hidden. */
export function engineFailure(error: unknown) {
  if (error instanceof EngineError) {
    const status = error.status === 0 ? 503 : error.status === 404 ? 404 : error.status >= 500 ? 502 : 400;
    // The engine's own wording names API flags the user can't set from here.
    if (/force_domain_override/.test(error.message)) return jsonError("One of these domains is already in use on this server", 409);
    return jsonError(error.message, status);
  }
  console.error("[engine]", error instanceof Error ? error.message : error);
  return jsonError(error instanceof Error ? error.message : "Something went wrong", 500);
}

export const ServiceName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9-]{0,38}[a-z0-9]$/, "Use 2–40 lowercase letters, numbers and dashes, starting with a letter");

const Port = z
  .string()
  .trim()
  .regex(/^\d{1,5}(,\d{1,5})*$/, "Port must be a number like 3000");

const Dir = z
  .string()
  .trim()
  .regex(/^\/[A-Za-z0-9._/-]*$/, "Folder must start with / and use plain characters")
  .refine((d) => !d.split("/").includes(".."), "Folder can't contain ..");

const Command = z.string().trim().max(500).refine((c) => !/[\r\n]/.test(c), "Use a single line");

export const EnvKey = z
  .string()
  .trim()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "Names use letters, numbers and _ and can't start with a number");

export const EnvPair = z.object({ key: EnvKey, value: z.string().max(32_768) });

const GitService = z
  .object({
    source: z.literal("git"),
    name: ServiceName,
    repo: z.string().trim().min(1, "Enter the repository").max(300),
    access: z.enum(["public", "token", "github", "key"]).default("public"),
    githubApp: z.number().int().positive().optional(),
    deployKey: z.string().regex(/^[a-z0-9]{8,40}$/).optional(),
    branch: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9._/-]+$/, "That doesn't look like a branch name"),
    buildPack: z.enum(BUILD_PACKS),
    port: Port,
    baseDirectory: Dir.optional(),
    gitUsername: z.string().trim().max(100).optional(),
    gitToken: z.string().trim().max(500).optional(),
    envText: z.string().max(200_000).default(""),
    framework: z.string().max(40).nullable().default(null),
    mail: z.boolean().default(false),
    server: z.string().regex(/^[a-z0-9]{8,40}$/).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const problem = repoProblem(v.access, v.repo);
    if (problem) ctx.addIssue({ code: "custom", path: ["repo"], message: problem });
    if (v.access === "token" && !v.gitToken) ctx.addIssue({ code: "custom", path: ["gitToken"], message: "Enter the access token" });
    if (v.access === "github" && !v.githubApp) ctx.addIssue({ code: "custom", path: ["githubApp"], message: "Choose a connected GitHub app" });
    if (v.access === "key" && !v.deployKey) ctx.addIssue({ code: "custom", path: ["deployKey"], message: "Choose a deploy key" });
  });

export const CreateService = z.discriminatedUnion("source", [
  GitService,
  z.object({
    source: z.literal("image"),
    name: ServiceName,
    image: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?$/, "Use an image name like nginx:alpine or ghcr.io/you/app:1.2"),
    port: Port,
    envText: z.string().max(200_000).default(""),
    framework: z.null().default(null),
    mail: z.boolean().default(false),
    server: z.string().regex(/^[a-z0-9]{8,40}$/).nullable().optional(),
  }),
]);

export const ServiceSettings = z.object({
  branch: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9._/-]+$/).optional(),
  buildPack: z.enum(BUILD_PACKS).optional(),
  port: Port.optional(),
  baseDirectory: Dir.optional(),
  publishDirectory: Dir.or(z.literal("")).optional(),
  installCommand: Command.optional(),
  buildCommand: Command.optional(),
  startCommand: Command.optional(),
  healthCheckPath: z.string().trim().regex(/^\/[A-Za-z0-9._/?=&-]*$/, "Health check path must start with /").or(z.literal("")).optional(),
});

/** Bastion field names → engine field names. Empty strings clear a value. */
export const DomainList = z.object({ hosts: z.array(Hostname).max(20) });

/** The engine's Docker network: its databases and apps reach each other here. */
export const ENGINE_NETWORK = "coolify";

const DbName = ServiceName;

export const CreateEngineDatabase = z.object({
  type: z.enum(["postgresql", "mysql", "mariadb", "mongodb", "redis", "keydb", "dragonfly", "clickhouse"]),
  name: DbName,
  image: z.string().trim().max(200).regex(/^[a-z0-9][a-z0-9._/:-]*$/, "Pick a version from the list"),
  memoryMb: z.coerce.number().int().min(0).max(65_536).default(0),
  server: z.string().regex(/^[a-z0-9]{8,40}$/).nullable().optional(),
});

export const EngineDatabaseSettings = z.object({
  isPublic: z.boolean().optional(),
  publicPort: z.coerce.number().int().min(1024, "Use a port from 1024 up").max(65_535).optional(),
  memoryMb: z.coerce.number().int().min(0).max(65_536).optional(),
});

export const BackupPlan = z.object({
  frequency: z.enum(["hourly", "daily", "weekly"]),
  keep: z.coerce.number().int().min(1, "Keep at least one").max(365).default(7),
  enabled: z.boolean().default(true),
});

const Confirm = {
  replaceExisting: z.boolean().default(true),
  confirmName: z.string().max(100),
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
};

export const RestoreRequest = z.discriminatedUnion("from", [
  z.object({ from: z.literal("backup"), execution: z.string().min(1).max(64), ...Confirm }),
  z.object({ from: z.literal("upload"), upload: z.string().uuid(), ...Confirm }),
]);
