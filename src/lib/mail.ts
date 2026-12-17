import "server-only";
import nodemailer from "nodemailer";
import { z } from "zod";
import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { SECURITY, type Smtp, type SmtpInput } from "./mailcore";

const KEY = "smtp";
const PASSWORD_PURPOSE = "smtp-password";

const Stored = z.object({
  provider: z.string(),
  host: z.string(),
  port: z.number(),
  security: z.enum(SECURITY),
  username: z.string(),
  password: z.string(),
  fromEmail: z.string(),
  fromName: z.string(),
  updatedAt: z.number(),
  updatedBy: z.string(),
});

export type SmtpPublic = Omit<z.infer<typeof Stored>, "password"> & { hasPassword: boolean };

function stored(): z.infer<typeof Stored> | null {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(KEY) as { value: string } | undefined;
  if (!row) return null;
  const parsed = Stored.safeParse(JSON.parse(row.value));
  return parsed.success ? parsed.data : null;
}

/** The settings without the password, safe to hand to a page. */
export function smtpSettings(): SmtpPublic | null {
  const s = stored();
  if (!s) return null;
  const { password, ...rest } = s;
  return { ...rest, hasPassword: password !== "" };
}

/** Full settings with the password decrypted. Server use only: sending, and writing app env. */
export function smtpConfig(): Smtp | null {
  const s = stored();
  if (!s) return null;
  return {
    provider: s.provider,
    host: s.host,
    port: s.port,
    security: s.security,
    username: s.username,
    password: s.password ? decrypt(s.password, PASSWORD_PURPOSE) : "",
    fromEmail: s.fromEmail,
    fromName: s.fromName,
  };
}

/** Builds the settings to save: an empty password keeps the one already stored. */
export function resolveSmtp(input: SmtpInput): Smtp {
  const password = input.password !== "" ? input.password : (smtpConfig()?.password ?? "");
  return { ...input, password };
}

export function saveSmtp(s: Smtp, by: string): void {
  const value: z.infer<typeof Stored> = {
    ...s,
    password: s.password ? encrypt(s.password, PASSWORD_PURPOSE) : "",
    updatedAt: Date.now(),
    updatedBy: by,
  };
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(KEY, JSON.stringify(value));
}

export function clearSmtp(): void {
  db().prepare("DELETE FROM settings WHERE key = ?").run(KEY);
}

function transport(s: Smtp) {
  return nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.security === "ssl",
    requireTLS: s.security === "starttls",
    auth: s.username || s.password ? { user: s.username, pass: s.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

export type Message = { to: string; subject: string; text: string; html: string };

/** Sends with the given settings, or the saved ones. Throws a readable error when it can't. */
export async function sendMail(message: Message, settings: Smtp | null = smtpConfig()): Promise<void> {
  if (!settings) throw new Error("Email isn't set up yet");
  const name = settings.fromName.replace(/["\\\r\n]/g, "").trim();
  try {
    await transport(settings).sendMail({
      from: name ? { name, address: settings.fromEmail } : settings.fromEmail,
      to: message.to,
      subject: message.subject.replace(/[\r\n]+/g, " "),
      text: message.text,
      html: message.html,
    });
  } catch (error) {
    throw new Error(readableSmtpError(error));
  }
}

/** SMTP errors are cryptic and can echo the server's banner; keep them short and useful. */
export function readableSmtpError(error: unknown): string {
  const e = error as { code?: string; responseCode?: number; message?: string };
  if (e.code === "EAUTH" || e.responseCode === 535) return "The SMTP server rejected the username or password";
  if (e.code === "ECONNECTION" || e.code === "ECONNREFUSED") return "Couldn't connect to the SMTP server. Check the host and port.";
  if (e.code === "ETIMEDOUT" || e.code === "ESOCKET")
    return "The SMTP server didn't answer in time. Check the host, the port and the security setting (port 465 uses SSL, 587 uses STARTTLS).";
  if (e.code === "EDNS") return "That SMTP host name doesn't resolve";
  if (e.code === "EENVELOPE") return "The SMTP server refused the sender or recipient address. Is the from address verified with your provider?";
  const msg = (e.message ?? "Sending failed").split("\n")[0] ?? "Sending failed";
  return msg.length > 200 ? `${msg.slice(0, 200)}…` : msg;
}
