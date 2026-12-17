import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { serverName } from "@/lib/alerts";
import { renderEmail } from "@/lib/emails";
import { sendMail } from "@/lib/mail";
import { hit } from "@/lib/rate-limit";

const Body = z.object({ to: z.email("Enter an email address") });

export async function POST(request: NextRequest) {
  const g = guard(request, "mail:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  // The panel's mail account mustn't become a way to spam arbitrary addresses.
  if (!hit(`mailtest:${g.session.user.id}`, 5, 15 * 60_000)) return jsonError("Too many test emails. Try again in 15 minutes.", 429);
  try {
    await sendMail({
      to: body.data.to,
      ...renderEmail(
        {
          subject: "Bastion test email",
          heading: "Test email",
          intro: "If you can read this, Bastion's email settings work.",
          tone: "good",
          footer: `Sent by Bastion on ${serverName()} because ${g.session.user.username} asked for a test.`,
        },
        serverName(),
      ),
    });
  } catch (error) {
    audit({ actor: g.session.user, ip: g.ip, action: "mail.test_failed", target: body.data.to, ok: false });
    return jsonError(error instanceof Error ? error.message : "Sending failed", 400);
  }
  audit({ actor: g.session.user, ip: g.ip, action: "mail.test_sent", target: body.data.to });
  return NextResponse.json({ ok: true });
}
