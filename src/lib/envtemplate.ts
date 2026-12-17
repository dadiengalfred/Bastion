// Pure helpers for an app's environment: reading the repo's own .env.example, turning it into
// production values, and the variables a linked database provides. No I/O, so they're testable.
import type { Engine } from "./engines";
import type { Tree } from "./frameworks";

export const TEMPLATE_FILES = [
  ".env.example",
  ".env.sample",
  ".env.dist",
  ".env.template",
  ".env.local.example",
  ".env.production.example",
];

const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export type EnvTemplate = { file: string; entries: [string, string][] };

/** Lenient: a template is someone else's file, so lines we can't read are skipped, not fatal. */
export function parseTemplate(text: string): [string, string][] {
  const seen = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    if (!KEY.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (/^(["']).*\1$/.test(value) && value.length >= 2) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "");
    seen.set(key, value);
    if (seen.size >= 300) break;
  }
  return [...seen];
}

export function readEnvTemplate(tree: Tree): EnvTemplate | null {
  for (const file of TEMPLATE_FILES) {
    const text = tree.read(file);
    if (text != null) return { file, entries: parseTemplate(text) };
  }
  return null;
}

/** Variables a framework's own build tooling exposes to the browser, so they're needed at build time. */
export const PUBLIC_PREFIXES = ["NEXT_PUBLIC_", "VITE_", "NUXT_PUBLIC_", "PUBLIC_", "REACT_APP_", "EXPO_PUBLIC_"];
export const isPublicKey = (key: string) => PUBLIC_PREFIXES.some((p) => key.startsWith(p));

/** CodeIgniter 4 builds every link from baseURL and expects it to end in a slash. */
export const ciBaseUrl = (url: string) => (url.endsWith("/") ? url : `${url}/`);

/** Keys the platform fills in itself, so they never count as missing. */
export function providedKeys(framework: string | null): Set<string> {
  const keys = new Set(["PORT"]);
  if (framework === "laravel") keys.add("APP_KEY");
  return keys;
}

/**
 * The template rewritten for a server: Laravel's local defaults (debug on, localhost URL) are
 * unsafe in production, and a committed APP_KEY must never be reused.
 */
export function productionEnv(framework: string | null, entries: [string, string][], url: string | null): [string, string][] {
  const out = new Map(entries);
  if (framework === "laravel") {
    out.delete("APP_KEY");
    out.set("APP_ENV", "production");
    out.set("APP_DEBUG", "false");
    if (url) out.set("APP_URL", url);
    if (out.get("LOG_LEVEL") === "debug") out.set("LOG_LEVEL", "error");
  }
  if (framework === "codeigniter") {
    out.set("CI_ENVIRONMENT", "production");
    if (url) out.set("app_baseURL", ciBaseUrl(url));
  }
  if (out.get("NODE_ENV") === "development") out.set("NODE_ENV", "production");
  return [...out];
}

/** Template keys not set yet, in template order. */
export function missingKeys(template: [string, string][] | null, set: Iterable<string>, framework: string | null): string[] {
  if (!template) return [];
  const have = new Set(set);
  const provided = providedKeys(framework);
  return template.map(([k]) => k).filter((k) => !have.has(k) && !provided.has(k));
}

/** `${NAME}` references to other variables, resolved the way dotenv does when it loads a file. */
export function expandRefs(vars: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) {
    out[k] = v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name: string) => out[name] ?? vars[name] ?? whole);
  }
  return out;
}

type Creds = { dbName: string; username: string; password: string };

/**
 * What linking a database sets. Laravel reads separate DB_* / REDIS_* keys (and DB_CONNECTION
 * would otherwise stay on SQLite); everything else takes one connection URL.
 */
export function databaseVars(
  framework: string | null,
  engine: Engine,
  c: Creds,
  host: string,
  port: number,
  url: string,
  key?: string | null,
): Record<string, string> {
  if (framework === "laravel") {
    const driver = { postgres: "pgsql", mysql: "mysql", mariadb: "mariadb" } as const;
    if (engine === "postgres" || engine === "mysql" || engine === "mariadb") {
      return {
        DB_CONNECTION: driver[engine],
        DB_HOST: host,
        DB_PORT: String(port),
        DB_DATABASE: c.dbName,
        DB_USERNAME: c.username,
        DB_PASSWORD: c.password,
      };
    }
    if (engine === "redis") return { REDIS_HOST: host, REDIS_PORT: String(port), REDIS_PASSWORD: c.password };
  }
  // CodeIgniter 4 overrides Config\Database from database_default_* variables.
  if (framework === "codeigniter" && (engine === "postgres" || engine === "mysql" || engine === "mariadb")) {
    return {
      database_default_DBDriver: engine === "postgres" ? "Postgre" : "MySQLi",
      database_default_hostname: host,
      database_default_port: String(port),
      database_default_database: c.dbName,
      database_default_username: c.username,
      database_default_password: c.password,
    };
  }
  return { [key || defaultUrlKey(engine)]: url };
}

export function defaultUrlKey(engine: Engine): string {
  if (engine === "mongodb") return "MONGODB_URI";
  if (engine === "redis") return "REDIS_URL";
  return "DATABASE_URL";
}

/** Variable names a link would set, for showing before the user confirms. */
export function databaseKeys(framework: string | null, engine: Engine, key?: string | null): string[] {
  const c = { dbName: "", username: "", password: "" };
  return Object.keys(databaseVars(framework, engine, c, "", 0, "", key));
}
