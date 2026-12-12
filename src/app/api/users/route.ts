import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/password";
import { canManage, Role } from "@/lib/permissions";
import { createUser, NewPassword, Username, usernameTaken } from "@/lib/users";

const Body = z.object({
  username: Username,
  password: NewPassword,
  role: Role,
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
});

export async function POST(request: NextRequest) {
  const g = guard(request, "users:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const { username, password, role, confirmPassword, code } = body.data;
  if (!canManage(g.session.user.role, role)) return jsonError("You can't create a user with that role", 403);
  const denied = await stepUp(g, confirmPassword, code);
  if (denied) return denied;
  if (usernameTaken(username)) return jsonError("That username is taken", 409);

  const user = createUser(username, await hashPassword(password), role);
  audit({ actor: g.session.user, ip: g.ip, action: "user.created", target: user.username, detail: { role } });
  return NextResponse.json({ user });
}
