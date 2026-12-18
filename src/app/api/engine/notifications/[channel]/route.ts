import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { CHANNEL_INFO, channelBody, emailFields, missingSecret, parseRecipients, readableRefusal, summarise } from "@/lib/notifycore";
import { chosenEvents } from "@/lib/notify";
import { requireEngine } from "@/lib/engine";
import { type Channel, CHANNELS, EngineError } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";
import { smtpConfig } from "@/lib/mail";

const Body = z.object({
  enabled: z.boolean(),
  secrets: z.record(z.string(), z.string().max(1000)).default({}),
  recipients: z.string().max(2000).optional(),
});

const isChannel = (c: string): c is Channel => (CHANNELS as readonly string[]).includes(c);

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/engine/notifications/[channel]">) {
  const g = guard(request, "notifications:manage");
  if (g instanceof NextResponse) return g;
  const { channel } = await ctx.params;
  if (!isChannel(channel)) return jsonError("Not found", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const allowed = new Set(CHANNEL_INFO[channel].secrets.map((s) => s.key));
  const secrets = Object.fromEntries(Object.entries(body.data.secrets).filter(([k, v]) => allowed.has(k) && v.trim() !== ""));
  try {
    const e = requireEngine();
    const current = summarise(channel, await e.channel(channel));
    const payload = channelBody(channel, { enabled: body.data.enabled, secrets, events: chosenEvents() });
    if (channel === "email") {
      const mail = smtpConfig();
      if (!mail) return jsonError("Set up email on the Email page first; alerts are sent with it", 400);
      const recipients = parseRecipients(body.data.recipients ?? current.recipients);
      if (!recipients) return jsonError("Enter one or more email addresses to send alerts to", 400);
      Object.assign(payload, emailFields(mail, recipients));
    } else if (body.data.enabled) {
      const missing = missingSecret(channel, current.saved, secrets);
      if (missing) return jsonError(`Enter the ${missing} first`, 400);
    }
    await e.updateChannel(channel, payload);
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "notify.channel",
      target: channel,
      detail: { enabled: body.data.enabled, changedSecrets: Object.keys(secrets) },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof EngineError && error.status >= 400 && error.status < 500) {
      return jsonError(readableRefusal(channel, error.message), 400);
    }
    return engineFailure(error);
  }
}
