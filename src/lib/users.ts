import "server-only";
import { z } from "zod";
import { decrypt, encrypt, sha256 } from "./crypto";
import { db, transaction } from "./db";
import { Role } from "./permissions";
import { generateRecoveryCodes, normalizeRecoveryCode, verifyTotp } from "./totp";

const TOTP_PURPOSE = "totp-secret";

const UserRow = z.object({
  id: z.number(),
  username: z.string(),
  password_hash: z.string(),
  role: Role,
  disabled: z.number(),
  totp_secret: z.string().nullable(),
  totp_pending: z.string().nullable(),
  totp_last_counter: z.number().nullable(),
  created_at: z.number(),
  password_changed_at: z.number(),
});
type UserRow = z.infer<typeof UserRow>;

export type User = {
  id: number;
  username: string;
  role: Role;
  disabled: boolean;
  totpEnabled: boolean;
  createdAt: number;
  passwordChangedAt: number;
};

function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    disabled: row.disabled === 1,
    totpEnabled: row.totp_secret !== null,
    createdAt: row.created_at,
    passwordChangedAt: row.password_changed_at,
  };
}

function rowById(id: number): UserRow | null {
  const row = db().prepare("SELECT * FROM users WHERE id = ?").get(id);
  return row ? UserRow.parse(row) : null;
}

export const Username = z
  .string()
  .trim()
  .min(3, "Username needs 3 or more characters")
  .max(32)
  .regex(/^[a-zA-Z0-9._-]+$/, "Use letters, numbers, dot, dash or underscore");

export const NewPassword = z.string().min(12, "Use at least 12 characters").max(200);

export function findUserById(id: number): User | null {
  const row = rowById(id);
  return row ? toUser(row) : null;
}

/** For sign-in only: includes the password hash. */
export function findCredentials(username: string): { user: User; passwordHash: string } | null {
  const row = db().prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!row) return null;
  const parsed = UserRow.parse(row);
  return { user: toUser(parsed), passwordHash: parsed.password_hash };
}

export function passwordHashOf(id: number): string | null {
  return rowById(id)?.password_hash ?? null;
}

export function listUsers(): User[] {
  return db()
    .prepare("SELECT * FROM users ORDER BY created_at")
    .all()
    .map((r) => toUser(UserRow.parse(r)));
}

export function countActiveOwners(): number {
  const row = db().prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND disabled = 0").get() as {
    n: number;
  };
  return Number(row.n);
}

export function createUser(username: string, passwordHash: string, role: Role): User {
  const now = Date.now();
  const result = db()
    .prepare(
      `INSERT INTO users (username, password_hash, role, created_at, password_changed_at) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(username, passwordHash, role, now, now);
  const user = findUserById(Number(result.lastInsertRowid));
  if (!user) throw new Error("User was not created");
  return user;
}

export function usernameTaken(username: string): boolean {
  return db().prepare("SELECT 1 FROM users WHERE username = ?").get(username) !== undefined;
}

export function setRole(id: number, role: Role): void {
  db().prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
}

export function setDisabled(id: number, disabled: boolean): void {
  db().prepare("UPDATE users SET disabled = ? WHERE id = ?").run(disabled ? 1 : 0, id);
}

export function setPasswordHash(id: number, passwordHash: string): void {
  db().prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?").run(passwordHash, Date.now(), id);
}

export function deleteUser(id: number): void {
  db().prepare("DELETE FROM users WHERE id = ?").run(id);
}

// --- Two-factor authentication ---

/** Stores a secret that only becomes active once the user proves their app shows the right code. */
export function setPendingTotp(id: number, secret: string): void {
  db().prepare("UPDATE users SET totp_pending = ? WHERE id = ?").run(encrypt(secret, TOTP_PURPOSE), id);
}

/** Activates the pending secret if `code` matches it. Returns fresh recovery codes, or null. */
export function confirmTotp(id: number, code: string, now = Date.now()): string[] | null {
  const row = rowById(id);
  if (!row?.totp_pending) return null;
  const secret = decrypt(row.totp_pending, TOTP_PURPOSE);
  const counter = verifyTotp(secret, code, now, null);
  if (counter === null) return null;
  const codes = generateRecoveryCodes();
  transaction(() => {
    db()
      .prepare("UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_counter = ? WHERE id = ?")
      .run(counter, id);
    replaceRecoveryCodes(id, codes);
  });
  return codes;
}

export function disableTotp(id: number): void {
  transaction(() => {
    db().prepare("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_counter = NULL WHERE id = ?").run(id);
    db().prepare("DELETE FROM recovery_codes WHERE user_id = ?").run(id);
  });
}

function replaceRecoveryCodes(id: number, codes: string[]): void {
  db().prepare("DELETE FROM recovery_codes WHERE user_id = ?").run(id);
  const insert = db().prepare("INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)");
  for (const code of codes) insert.run(id, sha256(normalizeRecoveryCode(code)));
}

export function regenerateRecoveryCodes(id: number): string[] {
  const codes = generateRecoveryCodes();
  transaction(() => replaceRecoveryCodes(id, codes));
  return codes;
}

export function unusedRecoveryCodes(id: number): number {
  const row = db().prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL").get(id) as {
    n: number;
  };
  return Number(row.n);
}

/**
 * Checks a second-factor code: an authenticator code, or else a one-time recovery code, which is
 * then spent. Records the time step so the same authenticator code can't be used twice.
 */
export function verifySecondFactor(id: number, code: string, now = Date.now()): "totp" | "recovery" | null {
  const row = rowById(id);
  if (!row?.totp_secret) return null;
  const secret = decrypt(row.totp_secret, TOTP_PURPOSE);
  const counter = verifyTotp(secret, code, now, row.totp_last_counter);
  if (counter !== null) {
    db().prepare("UPDATE users SET totp_last_counter = ? WHERE id = ?").run(counter, id);
    return "totp";
  }
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== 12) return null;
  const spent = db()
    .prepare("UPDATE recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL")
    .run(now, id, sha256(normalized));
  return Number(spent.changes) > 0 ? "recovery" : null;
}
