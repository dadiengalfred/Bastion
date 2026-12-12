import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { disableTotp } from "@/lib/users";

const Body = z.object({ password: z.string().max(1000), code: z.string().max(40) });

export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.password, body.data.code);
  if (denied) return denied;

  disableTotp(g.session.user.id);
  audit({ actor: g.session.user, ip: g.ip, action: "account.totp_disabled" });
  return NextResponse.json({ ok: true });
}
