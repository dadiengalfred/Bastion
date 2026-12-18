import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { type ChannelSummary, summarise } from "./notifycore";
import { db } from "./db";
import { requireEngine } from "./engine";
import { type Channel, CHANNELS, NOTIFY_EVENTS } from "./enginecore";
import { sendMail } from "./mail";

const KEY = "notify_events";
const EventList = z.array(z.string());

/** The alerts chosen on the page; applied to every channel. */
export function chosenEvents(): string[] {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(KEY) as { value: string } | undefined;
  const known = new Set<string>(NOTIFY_EVENTS.map((e) => e.id));
  if (row) {
    const parsed = EventList.safeParse(JSON.parse(row.value));
    if (parsed.success) return parsed.data.filter((e) => known.has(e));
  }
  return NOTIFY_EVENTS.filter((e) => e.on).map((e) => e.id);
}

export function saveChosenEvents(events: string[]) {
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(KEY, JSON.stringify(events));
}

export async function channelSummaries(): Promise<ChannelSummary[]> {
  const e = requireEngine();
  return Promise.all(CHANNELS.map(async (c) => summarise(c, await e.channel(c))));
}

const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

function isPrivate(ip: string): boolean {
  if (isIP(ip) === 4) return PRIVATE_V4.some((r) => r.test(ip));
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivate(v6.slice(7));
  return v6 === "::1" || v6 === "::" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

/** Refuses URLs that would make the panel call itself or the private network. */
async function publicUrl(raw: string, allowedHosts?: RegExp): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error("The address must start with https://");
  if (allowedHosts && !allowedHosts.test(url.hostname)) throw new Error("That isn't the right kind of address for this channel");
  const addrs = isIP(url.hostname) ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true }).catch(() => []);
  if (addrs.length === 0) throw new Error("That address doesn't resolve");
  if (addrs.some((a) => isPrivate(a.address))) throw new Error("That address points at a private network");
  return url;
}

async function post(url: URL, init: { json?: unknown; form?: Record<string, string> }) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: init.form ? { "content-type": "application/x-www-form-urlencoded" } : { "content-type": "application/json" },
    body: init.form ? new URLSearchParams(init.form).toString() : JSON.stringify(init.json),
  }).catch(() => {
    throw new Error("Couldn't reach it. Check the address.");
  });
  if (!res.ok) throw new Error(`It answered with an error (${res.status}). Check the details you saved.`);
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Sends a test through a channel using what's saved in the engine. */
export async function sendTest(channel: Channel, panel: string): Promise<void> {
  const s = await requireEngine().channel(channel);
  if (channel !== "email" && !Object.values(summarise(channel, s).saved).every(Boolean)) {
    throw new Error("Save the details first, then send a test");
  }
  const text = `Test alert from Bastion (${panel}). If you can read this, alerts reach you here.`;
  switch (channel) {
    case "email": {
      const to = str(s.smtp_recipients)
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean);
      if (to.length === 0) throw new Error("Save at least one recipient first");
      for (const r of to) await sendMail({ to: r, subject: "Bastion test alert", text, html: `<p>${text}</p>` });
      return;
    }
    case "discord": {
      const url = await publicUrl(str(s.discord_webhook_url), /^(discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)$/);
      return post(url, { json: { content: text } });
    }
    case "slack": {
      const url = await publicUrl(str(s.slack_webhook_url), /^hooks\.slack\.com$/);
      return post(url, { json: { text } });
    }
    case "telegram": {
      const token = str(s.telegram_token);
      if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new Error("The bot token doesn't look right");
      return post(new URL(`https://api.telegram.org/bot${token}/sendMessage`), { json: { chat_id: str(s.telegram_chat_id), text } });
    }
    case "pushover":
      return post(new URL("https://api.pushover.net/1/messages.json"), {
        form: { token: str(s.pushover_api_token), user: str(s.pushover_user_key), message: text, title: "Bastion" },
      });
    case "webhook": {
      const url = await publicUrl(str(s.webhook_url));
      return post(url, { json: { event: "test", message: text, source: "bastion" } });
    }
  }
}
