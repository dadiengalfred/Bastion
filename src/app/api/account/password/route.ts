import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import { revokeUserSessions } from "@/lib/session";
import { NewPassword, setPasswordHash } from "@/lib/users";

const Body = z.object({ currentPassword: z.string().max(1000), code: z.string().max(40).optional(), newPassword: NewPassword });

export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.currentPassword, body.data.code);
  if (denied) return denied;

  setPasswordHash(g.session.user.id, await hashPassword(body.data.newPassword));
  // Anyone who knew the old password is signed out; this browser stays in.
  const signedOut = revokeUserSessions(g.session.user.id, g.session.id);
  audit({ actor: g.session.user, ip: g.ip, action: "account.password_changed", detail: { signedOut } });
  return NextResponse.json({ ok: true, signedOut });
}
