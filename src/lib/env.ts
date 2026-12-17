import "server-only";
import { z } from "zod";

const schema = z.object({
  // First owner account, created once when the panel database is empty. After that, users live
  // in the database and these two are ignored.
  PANEL_USERNAME: z.string().min(1).optional(),
  // scrypt$N$r$p$saltB64$hashB64, made by `pnpm hash-password`
  PANEL_PASSWORD_HASH: z.string().startsWith("scrypt$").optional(),
  // Where the panel keeps its own SQLite database (users, sessions, audit log, settings).
  BASTION_DATA_DIR: z.string().default("/var/lib/bastion"),
  PANEL_SESSION_SECRET: z.string().min(32),
  // Origin of the panel itself, e.g. https://panel.example.com
  PANEL_ORIGIN: z.url(),
  // Parent domain shared by the panel and Studio so one login covers both,
  // e.g. .example.com. Leave empty in local dev.
  PANEL_COOKIE_DOMAIN: z.string().optional().default(""),
  STUDIO_URL: z.url(),
  SUPABASE_API_URL: z.url(),
  SUPABASE_DB_URL: z.string().startsWith("postgres"),
  SUPABASE_COMPOSE_PROJECT: z.string().default("supabase"),
  DOCKER_SOCKET: z.string().default("/var/run/docker.sock"),
  // Apps get <name>.<this> as their address, e.g. apps.example.com → shop.apps.example.com.
  // Empty means apps are reachable only on the server itself (local dev).
  BASTION_APPS_DOMAIN: z.string().optional().default(""),
  // Folder of per-app Caddy site files that the main Caddyfile imports. Empty disables routing.
  BASTION_PROXY_DIR: z.string().optional().default(""),
  // This server's public IPv4 (comma-separated if several), for checking custom domains' DNS.
  // Empty means "whatever the panel's own hostname resolves to".
  BASTION_PUBLIC_IP: z.string().optional().default(""),
  CADDY_CONFIG: z.string().default("/etc/caddy/Caddyfile"),
  // Deployment engine (Coolify) on 127.0.0.1, driven only from the server. Both empty = not connected.
  COOLIFY_API_URL: z.url().optional(),
  COOLIFY_API_TOKEN: z.string().min(20).optional(),
  // Where Caddy reaches the panel itself, for forward_auth in front of database studios.
  BASTION_PANEL_UPSTREAM: z.string().default("127.0.0.1:3000"),
  // Compose projects protected until an owner changes the list in the panel (comma-separated).
  // The Supabase project is always added.
  BASTION_PROTECTED_PROJECTS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
