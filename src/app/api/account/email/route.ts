import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { serverName } from "@/lib/alerts";
import { audit } from "@/lib/audit";
import { renderEmail } from "@/lib/emails";
import { sendMail, smtpConfig } from "@/lib/mail";
import { hit } from "@/lib/rate-limit";
import { EmailAddress, removeEmail, startEmailChange } from "@/lib/users";

// Changing where alerts go needs the password (and 2FA): otherwise a stolen session could quietly
// redirect "new sign-in" warnings away from the real owner.
const Start = z.object({ email: EmailAddress, confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Start);
  if ("error" in body) return body.error;
  if (!smtpConfig()) return jsonError("The server's email isn't set up yet. An admin can do it under Email.", 400);
  if (!hit(`emailcode:${g.session.user.id}`, 5, 60 * 60_000)) return jsonError("Too many codes sent. Try again in an hour.", 429);
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;

  const code = startEmailChange(g.session.user.id, body.data.email);
  try {
    await sendMail({
      to: body.data.email,
      ...renderEmail(
        {
          subject: `Your Bastion code: ${code}`,
          heading: `Your code is ${code}`,
          intro: `Enter it in the panel to get alerts for ${g.session.user.username} at this address. It works for 15 minutes.`,
          footer: `Sent by Bastion on ${serverName()}. If you didn't ask for this, ignore it: nothing changes without the code.`,
        },
        serverName(),
      ),
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not send the code", 400);
  }
  audit({ actor: g.session.user, ip: g.ip, action: "account.email_code_sent", target: body.data.email });
  return NextResponse.json({ ok: true });
}

const Remove = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

export async function DELETE(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Remove);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  removeEmail(g.session.user.id);
  audit({ actor: g.session.user, ip: g.ip, action: "account.email_removed" });
  return NextResponse.json({ ok: true });
}
