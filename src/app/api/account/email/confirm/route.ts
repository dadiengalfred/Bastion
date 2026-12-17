import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { serverName } from "@/lib/alerts";
import { audit } from "@/lib/audit";
import { renderEmail } from "@/lib/emails";
import { sendMail } from "@/lib/mail";
import { confirmEmail, findUserById } from "@/lib/users";

const Body = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });

export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const previous = findUserById(g.session.user.id)?.email ?? null;
  const result = confirmEmail(g.session.user.id, body.data.code);
  if ("error" in result) return jsonError(result.error, 400);

  // Tell the old address too, so a hijacked account can't move alerts away silently.
  if (previous && previous !== result.email) {
    await sendMail({
      to: previous,
      ...renderEmail(
        {
          subject: "[Bastion] Alerts moved to another address",
          heading: "Your alerts now go somewhere else",
          intro: `Alerts for ${g.session.user.username} now go to ${result.email}. If you didn't do this, sign in and change your password now.`,
          tone: "warn",
          rows: [
            ["IP address", g.ip],
            ["When", new Date().toUTCString()],
          ],
        },
        serverName(),
      ),
    }).catch(() => undefined);
  }
  audit({ actor: g.session.user, ip: g.ip, action: "account.email_changed", target: result.email });
  return NextResponse.json({ email: result.email });
}
