// Break-glass account recovery, run on the server itself (root):
//   echo "new password" | node scripts/reset-account.mts <username> [--reset-2fa] [--make-owner]
// Creates the account if it doesn't exist. Signs the account out everywhere.
import { join } from "node:path";
import { stdin } from "node:process";
import { createInterface } from "node:readline/promises";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "../src/lib/password.ts";

const [username, ...flags] = process.argv.slice(2);
if (!username || !/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
  console.error("Usage: echo PASSWORD | node scripts/reset-account.mts <username> [--reset-2fa] [--make-owner]");
  process.exit(1);
}
const rl = createInterface({ input: stdin, terminal: false });
const password = (await rl.question("")).trim();
rl.close();
if (password.length < 12) {
  console.error("Too short: use at least 12 characters. Nothing changed.");
  process.exit(1);
}

const dir = process.env.BASTION_DATA_DIR ?? "/var/lib/bastion";
const db = new DatabaseSync(join(dir, "bastion.db"));
db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
const hash = await hashPassword(password);
const now = Date.now();
const existing = db.prepare("SELECT id FROM users WHERE username = ?").get(username) as { id: number } | undefined;

db.exec("BEGIN IMMEDIATE");
let id: number;
if (existing) {
  id = existing.id;
  db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, disabled = 0 WHERE id = ?").run(hash, now, id);
} else {
  const r = db
    .prepare("INSERT INTO users (username, password_hash, role, created_at, password_changed_at) VALUES (?, ?, 'owner', ?, ?)")
    .run(username, hash, now, now);
  id = Number(r.lastInsertRowid);
}
if (flags.includes("--make-owner")) db.prepare("UPDATE users SET role = 'owner' WHERE id = ?").run(id);
if (flags.includes("--reset-2fa")) {
  db.prepare("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_counter = NULL WHERE id = ?").run(id);
  db.prepare("DELETE FROM recovery_codes WHERE user_id = ?").run(id);
}
db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now, id);
db.prepare("INSERT INTO audit (at, username, ip, action, target, detail, ok) VALUES (?, 'console', 'server', ?, ?, ?, 1)").run(
  now,
  existing ? "user.password_reset" : "user.created",
  username,
  JSON.stringify({ flags }),
);
db.exec("COMMIT");
console.log(`${existing ? "Updated" : "Created"} ${username}. All of its sessions are signed out.`);
