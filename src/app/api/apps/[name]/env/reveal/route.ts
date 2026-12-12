import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { findApp, formatEnv, getEnv } from "@/lib/apps";
import { audit } from "@/lib/audit";

const Body = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

// Secret values are shown only after re-confirming identity, and every reveal is audited.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env/reveal">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  audit({ actor: g.session.user, ip: g.ip, action: "app.env_revealed", target: app.name });
  return NextResponse.json({ text: formatEnv(getEnv(app)) });
}
