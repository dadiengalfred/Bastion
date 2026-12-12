import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { can, canManage } from "@/lib/permissions";
import { findSessionOwner, revokeSession } from "@/lib/session";
import { findUserById } from "@/lib/users";

// Anyone may sign out their own sessions; admins may sign out the sessions of users they manage.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/sessions/[id]/revoke">) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const { id } = await ctx.params;
  if (!/^[a-f0-9]{64}$/.test(id)) return jsonError("No such session", 404);
  const ownerId = findSessionOwner(id);
  const owner = ownerId === null ? null : findUserById(ownerId);
  if (!owner) return jsonError("No such session", 404);

  const actor = g.session.user;
  const allowed =
    owner.id === actor.id || (can(actor.role, "sessions:manage") && canManage(actor.role, owner.role));
  if (!allowed) return jsonError("Your role can't sign out this session", 403);

  revokeSession(id);
  audit({ actor, ip: g.ip, action: "session.revoked", target: owner.username, detail: { own: owner.id === actor.id } });
  return NextResponse.json({ ok: true, self: id === g.session.id });
}
