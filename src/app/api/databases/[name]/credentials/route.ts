import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { connectionInfo, findDatabase } from "@/lib/databases";

const Body = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

// Passwords are shown only after re-confirming identity, and every reveal is audited.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/databases/[name]/credentials">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const d = findDatabase((await ctx.params).name);
  if (!d) return jsonError("No such database", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  audit({ actor: g.session.user, ip: g.ip, action: "database.credentials_revealed", target: d.name });
  return NextResponse.json(connectionInfo(d, true));
}
