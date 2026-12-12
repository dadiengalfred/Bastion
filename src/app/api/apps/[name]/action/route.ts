import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { appAction, findApp } from "@/lib/apps";
import { audit } from "@/lib/audit";

const Body = z.object({ action: z.enum(["start", "stop", "restart"]) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/action">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    await appAction(app, body.data.action);
    audit({ actor: g.session.user, ip: g.ip, action: `app.${body.data.action}`, target: app.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Action failed", 500);
  }
}
