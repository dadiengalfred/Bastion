import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { type Guarded, guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import { canManage, Role } from "@/lib/permissions";
import { revokeUserSessions } from "@/lib/session";
import {
  countActiveOwners,
  deleteUser,
  disableTotp,
  findUserById,
  NewPassword,
  setDisabled,
  setPasswordHash,
  setRole,
  type User,
} from "@/lib/users";

const Confirm = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });
const Patch = Confirm.extend({
  role: Role.optional(),
  disabled: z.boolean().optional(),
  newPassword: NewPassword.optional(),
  resetTotp: z.literal(true).optional(),
});

async function target(g: Guarded, ctx: RouteContext<"/api/users/[id]">): Promise<User | NextResponse> {
  const id = Number((await ctx.params).id);
  const user = Number.isInteger(id) ? findUserById(id) : null;
  if (!user) return jsonError("No such user", 404);
  if (user.id === g.session.user.id) return jsonError("Change your own account from the Account page", 400);
  if (!canManage(g.session.user.role, user.role)) return jsonError("You can't manage this user", 403);
  return user;
}

// Leaving no enabled owner would lock everyone out of owner-only settings for good.
function removesLastOwner(user: User, change: { role?: Role; disabled?: boolean; deleted?: boolean }): boolean {
  if (user.role !== "owner" || user.disabled) return false;
  const losesOwner = change.deleted || change.disabled === true || (change.role !== undefined && change.role !== "owner");
  return losesOwner && countActiveOwners() <= 1;
}

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/users/[id]">) {
  const g = guard(request, "users:manage");
  if (g instanceof NextResponse) return g;
  const user = await target(g, ctx);
  if (user instanceof NextResponse) return user;
  const body = await parseBody(request, Patch);
  if ("error" in body) return body.error;
  const { role, disabled, newPassword, resetTotp, confirmPassword, code } = body.data;
  if (role && !canManage(g.session.user.role, role)) return jsonError("You can't give that role", 403);
  if (removesLastOwner(user, { role, disabled })) return jsonError("Bastion needs at least one enabled owner", 409);
  const denied = await stepUp(g, confirmPassword, code);
  if (denied) return denied;

  const actor = g.session.user;
  if (role && role !== user.role) {
    setRole(user.id, role);
    audit({ actor, ip: g.ip, action: "user.role_changed", target: user.username, detail: { from: user.role, to: role } });
  }
  if (disabled !== undefined && disabled !== user.disabled) {
    setDisabled(user.id, disabled);
    if (disabled) revokeUserSessions(user.id);
    audit({ actor, ip: g.ip, action: disabled ? "user.disabled" : "user.enabled", target: user.username });
  }
  if (newPassword) {
    setPasswordHash(user.id, await hashPassword(newPassword));
    revokeUserSessions(user.id);
    audit({ actor, ip: g.ip, action: "user.password_reset", target: user.username });
  }
  if (resetTotp) {
    disableTotp(user.id);
    revokeUserSessions(user.id);
    audit({ actor, ip: g.ip, action: "user.totp_reset", target: user.username });
  }
  return NextResponse.json({ user: findUserById(user.id) });
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/users/[id]">) {
  const g = guard(request, "users:manage");
  if (g instanceof NextResponse) return g;
  const user = await target(g, ctx);
  if (user instanceof NextResponse) return user;
  const body = await parseBody(request, Confirm);
  if ("error" in body) return body.error;
  if (removesLastOwner(user, { deleted: true })) return jsonError("Bastion needs at least one enabled owner", 409);
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;

  deleteUser(user.id);
  audit({ actor: g.session.user, ip: g.ip, action: "user.deleted", target: user.username, detail: { role: user.role } });
  return NextResponse.json({ ok: true });
}
