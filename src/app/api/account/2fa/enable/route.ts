import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { revokeUserSessions } from "@/lib/session";
import { confirmTotp } from "@/lib/users";

const Body = z.object({ code: z.string().max(20) });

export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;

  const recoveryCodes = confirmTotp(g.session.user.id, body.data.code);
  if (!recoveryCodes) return jsonError("That code didn't match. Check the time on your phone and try again.", 400);
  // Sessions opened before 2FA existed never proved a second factor.
  revokeUserSessions(g.session.user.id, g.session.id);
  audit({ actor: g.session.user, ip: g.ip, action: "account.totp_enabled" });
  return NextResponse.json({ recoveryCodes });
}
