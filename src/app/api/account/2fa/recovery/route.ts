import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { regenerateRecoveryCodes } from "@/lib/users";

const Body = z.object({ password: z.string().max(1000), code: z.string().max(40) });

export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  if (!g.session.user.totpEnabled) return jsonError("Turn on 2FA first", 409);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.password, body.data.code);
  if (denied) return denied;

  const recoveryCodes = regenerateRecoveryCodes(g.session.user.id);
  audit({ actor: g.session.user, ip: g.ip, action: "account.recovery_regenerated" });
  return NextResponse.json({ recoveryCodes });
}
