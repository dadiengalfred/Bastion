// Pure pieces of email: provider presets, the settings shape, and the variables an app gets when
// it's connected to the server's mail. No I/O, so they're testable.
import { z } from "zod";

export const SECURITY = ["ssl", "starttls", "none"] as const;
export type Security = (typeof SECURITY)[number];

export type Provider = {
  id: string;
  label: string;
  host: string;
  port: number;
  security: Security;
  /** Some providers use a fixed username and put the API key in the password. */
  username?: string;
  help: string;
};

export const PROVIDERS: Provider[] = [
  {
    id: "resend",
    label: "Resend",
    host: "smtp.resend.com",
    port: 465,
    security: "ssl",
    username: "resend",
    help: "Password is an API key from resend.com/api-keys. Verify your domain there first.",
  },
  {
    id: "brevo",
    label: "Brevo",
    host: "smtp-relay.brevo.com",
    port: 587,
    security: "starttls",
    help: "Username and SMTP key are under Brevo → SMTP & API → SMTP.",
  },
  {
    id: "mailgun",
    label: "Mailgun",
    host: "smtp.mailgun.org",
    port: 587,
    security: "starttls",
    help: "Use the SMTP credentials of your sending domain (Domain settings → SMTP credentials).",
  },
  {
    id: "ses",
    label: "Amazon SES",
    host: "email-smtp.us-east-1.amazonaws.com",
    port: 587,
    security: "starttls",
    help: "Change the region in the host to yours. Create SMTP credentials in the SES console.",
  },
  {
    id: "postmark",
    label: "Postmark",
    host: "smtp.postmarkapp.com",
    port: 587,
    security: "starttls",
    help: "Username and password are both your server API token.",
  },
  {
    id: "sendgrid",
    label: "SendGrid",
    host: "smtp.sendgrid.net",
    port: 587,
    security: "starttls",
    username: "apikey",
    help: "Password is a SendGrid API key with Mail Send access.",
  },
  {
    id: "zoho",
    label: "Zoho Mail",
    host: "smtp.zoho.com",
    port: 465,
    security: "ssl",
    help: "Use the full mailbox address as the username and an app-specific password.",
  },
  {
    id: "gmail",
    label: "Gmail / Google Workspace",
    host: "smtp.gmail.com",
    port: 587,
    security: "starttls",
    help: "Needs 2-step verification and an app password. Google limits daily sending; fine for alerts, not for bulk.",
  },
  { id: "custom", label: "Other SMTP server", host: "", port: 587, security: "starttls", help: "Any SMTP server." },
];

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id) ?? null;

const Host = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter the SMTP host")
  .max(253)
  .regex(/^[a-z0-9.-]+$/, "Enter a host name like smtp.example.com");

export const SmtpInput = z.object({
  provider: z.string().max(32),
  host: Host,
  port: z.coerce.number().int().min(1).max(65535),
  security: z.enum(SECURITY),
  username: z.string().trim().max(320),
  // Empty on an update means "keep the saved password", so it never has to travel back to the browser.
  password: z.string().max(1000),
  fromEmail: z.email("Enter the address mail is sent from"),
  fromName: z.string().trim().max(100),
});
export type SmtpInput = z.infer<typeof SmtpInput>;

export type Smtp = Omit<SmtpInput, "password"> & { password: string };

/** "Name <address>", with the name quoted so commas or angle brackets in it can't add recipients. */
export function fromHeader(s: Pick<Smtp, "fromEmail" | "fromName">): string {
  const name = s.fromName.replace(/["\\\r\n]/g, "").trim();
  return name ? `"${name}" <${s.fromEmail}>` : s.fromEmail;
}

/**
 * What connecting an app to the server's mail sets, in the names its framework reads. Keys the
 * repo's own .env.example already uses for SMTP are filled in too, whatever its framework.
 */
export function mailVars(framework: string | null, s: Smtp, templateKeys: string[] = []): Record<string, string> {
  const port = String(s.port);
  const laravel = {
    MAIL_MAILER: "smtp",
    MAIL_SCHEME: s.security === "ssl" ? "smtps" : "smtp",
    MAIL_HOST: s.host,
    MAIL_PORT: port,
    MAIL_USERNAME: s.username,
    MAIL_PASSWORD: s.password,
    MAIL_ENCRYPTION: s.security === "ssl" ? "ssl" : s.security === "starttls" ? "tls" : "null",
    MAIL_FROM_ADDRESS: s.fromEmail,
    MAIL_FROM_NAME: s.fromName,
  };
  // CodeIgniter 4 overrides Config\Email from email_* variables (dots aren't valid in env names).
  const codeigniter = {
    email_protocol: "smtp",
    email_SMTPHost: s.host,
    email_SMTPPort: port,
    email_SMTPUser: s.username,
    email_SMTPPass: s.password,
    email_SMTPCrypto: s.security === "ssl" ? "ssl" : s.security === "starttls" ? "tls" : "",
    email_fromEmail: s.fromEmail,
    email_fromName: s.fromName,
  };
  const django = {
    EMAIL_BACKEND: "django.core.mail.backends.smtp.EmailBackend",
    EMAIL_HOST: s.host,
    EMAIL_PORT: port,
    EMAIL_HOST_USER: s.username,
    EMAIL_HOST_PASSWORD: s.password,
    EMAIL_USE_SSL: s.security === "ssl" ? "True" : "False",
    EMAIL_USE_TLS: s.security === "starttls" ? "True" : "False",
    DEFAULT_FROM_EMAIL: fromHeader(s),
  };
  const generic = {
    SMTP_HOST: s.host,
    SMTP_PORT: port,
    SMTP_USER: s.username,
    SMTP_PASS: s.password,
    SMTP_SECURE: s.security === "ssl" ? "true" : "false",
    SMTP_FROM: fromHeader(s),
  };

  const families: Record<string, string>[] = [];
  if (framework === "laravel") families.push(laravel);
  else if (framework === "codeigniter") families.push(codeigniter);
  else if (framework === "django") families.push(django);
  else families.push(generic);

  const wanted = new Set(templateKeys);
  for (const family of [laravel, django, generic]) {
    if (!families.includes(family) && Object.keys(family).some((k) => k !== "DEFAULT_FROM_EMAIL" && wanted.has(k))) {
      families.push(family);
    }
  }
  return Object.assign({}, ...families);
}

/** Names `mailVars` would set, for showing before the user confirms (no secrets involved). */
export function mailKeys(framework: string | null, templateKeys: string[] = []): string[] {
  const blank: Smtp = {
    provider: "custom",
    host: "h",
    port: 587,
    security: "starttls",
    username: "",
    password: "",
    fromEmail: "a@b.c",
    fromName: "",
  };
  return Object.keys(mailVars(framework, blank, templateKeys));
}

/** Does this repo's .env.example expect to send mail? Used to suggest connecting it. */
export function wantsMail(framework: string | null, templateKeys: string[]): boolean {
  if (framework === "laravel" || framework === "codeigniter") return true;
  return templateKeys.some((k) => /^(MAIL|SMTP|EMAIL)_/.test(k));
}
