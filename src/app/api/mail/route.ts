import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { resyncMailApps } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { clearSmtp, resolveSmtp, saveSmtp, sendMail, smtpSettings } from "@/lib/mail";
import { SmtpInput } from "@/lib/mailcore";
import { renderEmail } from "@/lib/emails";
import { serverName } from "@/lib/alerts";

const Save = SmtpInput.extend({
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
  // Where to send a test before saving; nothing is saved if it fails.
  testTo: z.email().optional(),
});

export async function PUT(request: NextRequest) {
  const g = guard(request, "mail:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Save);
  if ("error" in body) return body.error;
  const { confirmPassword, code, testTo, ...input } = body.data;
  const denied = await stepUp(g, confirmPassword, code);
  if (denied) return denied;

  const settings = resolveSmtp(input);
  if (testTo) {
    try {
      await sendMail(
        {
          to: testTo,
          ...renderEmail(
            {
              subject: "Bastion email works",
              heading: "Email is set up",
              intro: `This test came through ${settings.host}:${settings.port}. Bastion can now send alerts, and your apps can send mail through it.`,
              tone: "good",
              footer: `Sent by Bastion on ${serverName()} because ${g.session.user.username} saved the email settings.`,
            },
            serverName(),
          ),
        },
        settings,
      );
    } catch (error) {
      return jsonError(`Not saved: the test email failed. ${error instanceof Error ? error.message : ""}`, 400);
    }
  }
  const before = smtpSettings();
  saveSmtp(settings, g.session.user.username);
  const apps = resyncMailApps();
  audit({
    actor: g.session.user,
    ip: g.ip,
    action: "mail.settings_changed",
    detail: { provider: settings.provider, host: settings.host, port: settings.port, from: settings.fromEmail, before: before?.host ?? null, apps, tested: !!testTo },
  });
  return NextResponse.json({ ok: true, apps });
}

const Remove = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

export async function DELETE(request: NextRequest) {
  const g = guard(request, "mail:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Remove);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  clearSmtp();
  const apps = resyncMailApps();
  audit({ actor: g.session.user, ip: g.ip, action: "mail.settings_removed", detail: { apps } });
  return NextResponse.json({ ok: true, apps });
}
