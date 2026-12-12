// What each database engine needs to run in a container and to be queried from the panel.
// Pure (no Docker calls), so the command builders can be unit-tested.

export const ENGINES = ["postgres", "mysql", "mariadb", "mongodb", "redis"] as const;
export type Engine = (typeof ENGINES)[number];

type Creds = { dbName: string; username: string; password: string };

export type EngineSpec = {
  label: string;
  blurb: string;
  versions: string[];
  image: (version: string) => string;
  port: number;
  dataPath: string;
  defaultMemoryMb: number;
  /** Below this the engine can't start reliably, so the panel won't create it smaller. */
  minMemoryMb: number;
  /** Console language, for the editor placeholder. */
  console: { language: string; example: string };
  env: (c: Creds) => Record<string, string>;
  command?: (c: Creds) => string[];
  health: (c: Creds) => string[];
  /** `docker exec` arguments (after the container name is inserted) that run one console input. */
  exec: (c: Creds, input: string) => { env: Record<string, string>; argv: string[] };
  url: (c: Creds, host: string, port: number) => string;
  cli: (c: Creds, port: number) => string;
};

export const ENGINE_SPECS: Record<Engine, EngineSpec> = {
  postgres: {
    label: "PostgreSQL",
    blurb: "The general-purpose SQL database. Best default for most apps.",
    versions: ["17", "16", "15"],
    image: (v) => `postgres:${v}-alpine`,
    port: 5432,
    dataPath: "/var/lib/postgresql/data",
    defaultMemoryMb: 512,
    minMemoryMb: 128,
    console: { language: "SQL", example: "SELECT now(), current_database();" },
    env: (c) => ({ POSTGRES_USER: c.username, POSTGRES_PASSWORD: c.password, POSTGRES_DB: c.dbName }),
    health: (c) => ["pg_isready", "-U", c.username, "-d", c.dbName],
    exec: (c, input) => ({
      env: {},
      argv: ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-P", "pager=off", "-U", c.username, "-d", c.dbName, "-c", input],
    }),
    url: (c, host, port) => `postgresql://${c.username}:${encodeURIComponent(c.password)}@${host}:${port}/${c.dbName}`,
    cli: (c, port) => `psql "postgresql://${c.username}@127.0.0.1:${port}/${c.dbName}"`,
  },
  mysql: {
    label: "MySQL",
    blurb: "The classic for Laravel, WordPress and PHP apps.",
    versions: ["8.4", "8.0"],
    image: (v) => `mysql:${v}`,
    port: 3306,
    dataPath: "/var/lib/mysql",
    defaultMemoryMb: 768,
    minMemoryMb: 512,
    console: { language: "SQL", example: "SHOW TABLES;" },
    env: (c) => ({
      MYSQL_ROOT_PASSWORD: c.password,
      MYSQL_DATABASE: c.dbName,
      MYSQL_USER: c.username,
      MYSQL_PASSWORD: c.password,
    }),
    // An anonymous ping is "access denied" on 8.4, which --silent reports as a failure.
    health: (c) => ["mysqladmin", "ping", "-h", "127.0.0.1", "-u", c.username, `--password=${c.password}`, "--silent"],
    exec: (c, input) => ({
      env: { MYSQL_PWD: c.password },
      argv: ["mysql", "--table", "-u", c.username, c.dbName, "-e", input],
    }),
    url: (c, host, port) => `mysql://${c.username}:${encodeURIComponent(c.password)}@${host}:${port}/${c.dbName}`,
    cli: (c, port) => `mysql -h 127.0.0.1 -P ${port} -u ${c.username} -p ${c.dbName}`,
  },
  mariadb: {
    label: "MariaDB",
    blurb: "Open-source MySQL drop-in, a little lighter on memory.",
    versions: ["11.4", "10.11"],
    image: (v) => `mariadb:${v}`,
    port: 3306,
    dataPath: "/var/lib/mysql",
    defaultMemoryMb: 512,
    minMemoryMb: 256,
    console: { language: "SQL", example: "SHOW TABLES;" },
    env: (c) => ({
      MARIADB_ROOT_PASSWORD: c.password,
      MARIADB_DATABASE: c.dbName,
      MARIADB_USER: c.username,
      MARIADB_PASSWORD: c.password,
    }),
    health: () => ["healthcheck.sh", "--connect", "--innodb_initialized"],
    exec: (c, input) => ({
      env: { MYSQL_PWD: c.password },
      argv: ["mariadb", "--table", "-u", c.username, c.dbName, "-e", input],
    }),
    url: (c, host, port) => `mysql://${c.username}:${encodeURIComponent(c.password)}@${host}:${port}/${c.dbName}`,
    cli: (c, port) => `mariadb -h 127.0.0.1 -P ${port} -u ${c.username} -p ${c.dbName}`,
  },
  mongodb: {
    label: "MongoDB",
    blurb: "Document database: store JSON-like records without a fixed schema.",
    versions: ["8.0", "7.0"],
    image: (v) => `mongo:${v}`,
    port: 27017,
    dataPath: "/data/db",
    defaultMemoryMb: 768,
    minMemoryMb: 512,
    console: { language: "JavaScript (mongosh)", example: "db.getCollectionNames()" },
    env: (c) => ({
      MONGO_INITDB_ROOT_USERNAME: c.username,
      MONGO_INITDB_ROOT_PASSWORD: c.password,
      MONGO_INITDB_DATABASE: c.dbName,
    }),
    // WiredTiger takes half the RAM it sees unless told otherwise; keep it inside the container cap.
    command: () => ["mongod", "--wiredTigerCacheSizeGB", "0.25"],
    // mongosh is a whole Node.js process; running it every 10s inside a small memory cap starves
    // the database itself. A port check is enough to know mongod is accepting connections.
    health: () => ["bash", "-c", "echo > /dev/tcp/127.0.0.1/27017"],
    exec: (c, input) => ({
      env: {},
      argv: [
        "mongosh",
        "--quiet",
        "--username",
        c.username,
        "--password",
        c.password,
        "--authenticationDatabase",
        "admin",
        c.dbName,
        "--eval",
        input,
      ],
    }),
    url: (c, host, port) =>
      `mongodb://${c.username}:${encodeURIComponent(c.password)}@${host}:${port}/${c.dbName}?authSource=admin`,
    cli: (c, port) => `mongosh "mongodb://${c.username}@127.0.0.1:${port}/${c.dbName}?authSource=admin"`,
  },
  redis: {
    label: "Redis",
    blurb: "In-memory key-value store for caches, queues and sessions.",
    versions: ["7.4", "7.2"],
    image: (v) => `redis:${v}-alpine`,
    port: 6379,
    dataPath: "/data",
    defaultMemoryMb: 256,
    minMemoryMb: 64,
    console: { language: "Redis commands", example: "INFO server" },
    env: () => ({}),
    command: (c) => ["redis-server", "--requirepass", c.password, "--appendonly", "yes"],
    health: (c) => ["redis-cli", "--no-auth-warning", "-a", c.password, "ping"],
    exec: (c, input) => ({
      env: {},
      argv: ["redis-cli", "--no-auth-warning", "-a", c.password, ...splitArgs(input)],
    }),
    url: (c, host, port) => `redis://default:${encodeURIComponent(c.password)}@${host}:${port}`,
    cli: (_c, port) => `redis-cli -h 127.0.0.1 -p ${port} --askpass`,
  },
};

/** Splits `SET greeting "hello world"` into ["SET", "greeting", "hello world"]. */
export function splitArgs(input: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let any = false;
  for (const char of input.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      any = true;
    } else if (/\s/.test(char)) {
      if (current || any) out.push(current);
      current = "";
      any = false;
    } else {
      current += char;
    }
  }
  if (current || any) out.push(current);
  return out;
}

export function isEngine(value: string): value is Engine {
  return (ENGINES as readonly string[]).includes(value);
}
