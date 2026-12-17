import "server-only";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { env } from "./env";

// Each entry runs once, in order; PRAGMA user_version records how far a database has got.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner','admin','operator','viewer')),
    disabled INTEGER NOT NULL DEFAULT 0,
    totp_secret TEXT,
    totp_pending TEXT,
    totp_last_counter INTEGER,
    created_at INTEGER NOT NULL,
    password_changed_at INTEGER NOT NULL
  );
  CREATE TABLE recovery_codes (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used_at INTEGER
  );
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    ip TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    revoked_at INTEGER
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE audit (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    user_id INTEGER,
    username TEXT,
    ip TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    ok INTEGER NOT NULL
  );
  CREATE INDEX audit_at ON audit(at);
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE databases (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    engine TEXT NOT NULL,
    version TEXT NOT NULL,
    db_name TEXT NOT NULL,
    username TEXT NOT NULL,
    password TEXT NOT NULL,
    host_port INTEGER NOT NULL UNIQUE,
    memory_mb INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL
  );
  CREATE TABLE apps (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    source TEXT NOT NULL CHECK (source IN ('git','image')),
    repo_url TEXT,
    branch TEXT,
    root_dir TEXT,
    image TEXT,
    framework TEXT,
    port INTEGER,
    install_command TEXT,
    build_command TEXT,
    start_command TEXT,
    domain TEXT UNIQUE,
    memory_mb INTEGER NOT NULL,
    cpus REAL NOT NULL,
    env TEXT,
    current_deployment INTEGER,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL
  );
  CREATE TABLE deployments (
    id INTEGER PRIMARY KEY,
    app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('queued','building','starting','live','failed','superseded','cancelled')),
    commit_sha TEXT,
    framework TEXT,
    image_tag TEXT,
    container TEXT,
    host_port INTEGER,
    error TEXT,
    created_at INTEGER NOT NULL,
    finished_at INTEGER,
    created_by TEXT NOT NULL
  );
  CREATE INDEX deployments_app ON deployments(app_id, id);
  `,
  // 3: the port the app listens on inside its container, so a rollback starts it the same way.
  `ALTER TABLE deployments ADD COLUMN app_port INTEGER;`,
  // 4: the repo's .env.example (to show what's still unset) and when the variables last changed
  // (to offer a redeploy once they differ from what's running).
  `ALTER TABLE apps ADD COLUMN env_template TEXT;
   ALTER TABLE apps ADD COLUMN env_changed_at INTEGER;`,
  // 5: each service counts its own deploys from 1; the id stays global for logs and links.
  `ALTER TABLE deployments ADD COLUMN number INTEGER;
   UPDATE deployments SET number =
     (SELECT COUNT(*) FROM deployments d WHERE d.app_id = deployments.app_id AND d.id <= deployments.id);
   CREATE UNIQUE INDEX deployments_app_number ON deployments(app_id, number);`,
  // 6: email. Apps that send through the server's SMTP (re-synced when it changes), and each
  // user's alert address, proven by a code before anything is sent there, plus what they want.
  `ALTER TABLE apps ADD COLUMN mail_linked INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE users ADD COLUMN email TEXT;
   ALTER TABLE users ADD COLUMN email_pending TEXT;
   ALTER TABLE users ADD COLUMN email_code_hash TEXT;
   ALTER TABLE users ADD COLUMN email_code_expires INTEGER;
   ALTER TABLE users ADD COLUMN email_code_tries INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE users ADD COLUMN alerts TEXT;`,
  `CREATE TABLE domains (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     app_id INTEGER NOT NULL,
     hostname TEXT NOT NULL UNIQUE,
     redirect_to TEXT,
     status TEXT NOT NULL DEFAULT 'pending',
     message TEXT,
     https INTEGER NOT NULL DEFAULT 0,
     checked_at INTEGER,
     verified_at INTEGER,
     created_at INTEGER NOT NULL,
     created_by TEXT NOT NULL
   );
   CREATE INDEX domains_app ON domains (app_id);`,
];

const globalForDb = globalThis as unknown as { bastionDb?: DatabaseSync };

function open(): DatabaseSync {
  const dir = env().BASTION_DATA_DIR;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "bastion.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  bootstrapOwner(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  const current = Number(row?.user_version ?? 0);
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version] ?? "");
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

// Upgrades an install that predates the users table: the login from the env file becomes the
// first owner, so nobody is locked out by the upgrade.
function bootstrapOwner(db: DatabaseSync): void {
  const count = db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
  if (Number(count.n) > 0) return;
  const { PANEL_USERNAME, PANEL_PASSWORD_HASH } = env();
  if (!PANEL_USERNAME || !PANEL_PASSWORD_HASH) return;
  const now = Date.now();
  db.prepare(
    `INSERT INTO users (username, password_hash, role, created_at, password_changed_at)
     VALUES (?, ?, 'owner', ?, ?)`,
  ).run(PANEL_USERNAME, PANEL_PASSWORD_HASH, now, now);
  db.prepare(
    `INSERT INTO audit (at, username, ip, action, target, ok) VALUES (?, 'system', 'local', 'user.bootstrap', ?, 1)`,
  ).run(now, PANEL_USERNAME);
}

export function db(): DatabaseSync {
  globalForDb.bastionDb ??= open();
  return globalForDb.bastionDb;
}

/** Runs `fn` in one transaction. node:sqlite is synchronous, so nothing can interleave. */
export function transaction<T>(fn: () => T): T {
  const conn = db();
  conn.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    conn.exec("COMMIT");
    return result;
  } catch (error) {
    conn.exec("ROLLBACK");
    throw error;
  }
}
