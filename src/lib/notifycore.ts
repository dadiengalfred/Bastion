// Pure pieces of alerts: which secret each channel needs, how engine settings become a safe
// summary for the page, and the body that saves a channel. No I/O, so it's testable.
import { type Channel, eventKey, NOTIFY_EVENTS } from "./enginecore.ts";

export type SecretField = { key: string; label: string; placeholder: string; help?: string };

export const CHANNEL_INFO: Record<Channel, { label: string; secrets: SecretField[] }> = {
  email: { label: "Email", secrets: [] },
  discord: {
    label: "Discord",
    secrets: [
      {
        key: "discord_webhook_url",
        label: "Webhook URL",
        placeholder: "https://discord.com/api/webhooks/…",
        help: "Channel settings → Integrations → Webhooks → New webhook → Copy URL.",
      },
    ],
  },
  slack: {
    label: "Slack",
    secrets: [
      {
        key: "slack_webhook_url",
        label: "Webhook URL",
        placeholder: "https://hooks.slack.com/services/…",
        help: "Create an app with Incoming Webhooks turned on and add one for the channel.",
      },
    ],
  },
  telegram: {
    label: "Telegram",
    secrets: [
      { key: "telegram_token", label: "Bot token", placeholder: "123456:ABC…", help: "From @BotFather after /newbot." },
      { key: "telegram_chat_id", label: "Chat ID", placeholder: "-1001234567890", help: "Add the bot to the chat; the ID is in getUpdates." },
    ],
  },
  pushover: {
    label: "Pushover",
    secrets: [
      { key: "pushover_user_key", label: "User key", placeholder: "u…", help: "On your Pushover dashboard." },
      { key: "pushover_api_token", label: "App token", placeholder: "a…", help: "Create an application on pushover.net." },
    ],
  },
  webhook: {
    label: "Webhook",
    secrets: [
      {
        key: "webhook_url",
        label: "URL",
        placeholder: "https://example.com/hooks/bastion",
        help: "Receives a JSON POST for each alert. It must be a public address.",
      },
    ],
  },
};

const ENABLED_KEY: Record<Channel, string> = {
  email: "smtp_enabled",
  discord: "discord_enabled",
  slack: "slack_enabled",
  telegram: "telegram_enabled",
  pushover: "pushover_enabled",
  webhook: "webhook_enabled",
};

/** Alerts Bastion doesn't offer; switched off so a channel only says what the page shows. */
const HIDDEN_EVENTS = ["docker_cleanup_success", "server_patch", "traefik_outdated", "image_vulnerabilities"];

export type ChannelSummary = {
  channel: Channel;
  enabled: boolean;
  /** Which secrets are saved. Their values never leave the server. */
  saved: Record<string, boolean>;
  recipients: string;
};

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

export function summarise(channel: Channel, settings: Record<string, unknown>): ChannelSummary {
  const saved: Record<string, boolean> = {};
  for (const s of CHANNEL_INFO[channel].secrets) saved[s.key] = filled(settings[s.key]);
  if (channel === "email") saved.smtp = filled(settings.smtp_host) && filled(settings.smtp_from_address);
  return {
    channel,
    enabled: settings[ENABLED_KEY[channel]] === true,
    saved,
    recipients: channel === "email" && typeof settings.smtp_recipients === "string" ? settings.smtp_recipients : "",
  };
}

/** A channel is ready to switch on once every secret it needs is saved or being sent now. */
export function missingSecret(channel: Channel, saved: Record<string, boolean>, incoming: Record<string, string>): string | null {
  for (const s of CHANNEL_INFO[channel].secrets) if (!saved[s.key] && !incoming[s.key]) return s.label;
  return null;
}

export function eventSwitches(channel: Channel, events: readonly string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const e of NOTIFY_EVENTS) out[eventKey(e.id, channel)] = events.includes(e.id);
  for (const e of HIDDEN_EVENTS) out[eventKey(e, channel)] = false;
  if (channel === "email") out.deployment_commit_details_email_notifications = false;
  return out;
}

export type MailSource = {
  host: string;
  port: number;
  security: "ssl" | "starttls" | "none";
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
};

/** The engine's email fields, filled from the panel's own mail settings. */
export function emailFields(mail: MailSource, recipients: string[]): Record<string, unknown> {
  return {
    use_instance_email_settings: false,
    resend_enabled: false,
    smtp_host: mail.host,
    smtp_port: mail.port,
    smtp_encryption: mail.security === "ssl" ? "tls" : mail.security,
    smtp_username: mail.username || null,
    smtp_password: mail.password || null,
    smtp_from_address: mail.fromEmail,
    smtp_from_name: mail.fromName || "Bastion",
    smtp_recipients: recipients.join(","),
  };
}

/** Everything a channel save sends to the engine. */
export function channelBody(
  channel: Channel,
  input: { enabled: boolean; secrets: Record<string, string>; events: readonly string[] },
): Record<string, unknown> {
  const body: Record<string, unknown> = { [ENABLED_KEY[channel]]: input.enabled, ...eventSwitches(channel, input.events) };
  for (const s of CHANNEL_INFO[channel].secrets) {
    const v = input.secrets[s.key]?.trim();
    if (v) body[s.key] = v;
  }
  return body;
}

export const RECIPIENT = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

export function parseRecipients(text: string): string[] | null {
  const list = text
    .split(/[\s,;]+/)
    .map((r) => r.trim())
    .filter(Boolean);
  if (list.length === 0 || list.length > 20 || !list.every((r) => RECIPIENT.test(r))) return null;
  return [...new Set(list)];
}

/** The engine's refusals, reworded: no engine links or field names on the page. */
export function readableRefusal(channel: Channel, message: string): string {
  if (/local or private address/i.test(message)) {
    return channel === "email"
      ? "The mail server on the Email page is on a private address, and alerts can only go through one on the internet. Use a provider such as Resend, Brevo or Gmail there."
      : "That address points at a private network. Use a public address.";
  }
  if (/link-local/i.test(message)) return "That address can't be used. Use a public address.";
  const secret = CHANNEL_INFO[channel].secrets.find((s) => message.includes(s.key));
  const cleaned = message.replace(/\s*Configure allowed internal targets:[\s\S]*$/, "");
  return secret ? cleaned.replaceAll(secret.key, secret.label) : cleaned;
}
