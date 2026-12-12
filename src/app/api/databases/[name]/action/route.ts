import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { databaseAction, findDatabase } from "@/lib/databases";

const Body = z.object({ action: z.enum(["start", "stop", "restart"]) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/databases/[name]/action">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const d = findDatabase((await ctx.params).name);
  if (!d) return jsonError("No such database", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    await databaseAction(d, body.data.action);
    audit({ actor: g.session.user, ip: g.ip, action: `database.${body.data.action}`, target: d.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    audit({ actor: g.session.user, ip: g.ip, action: `database.${body.data.action}`, target: d.name, ok: false });
    return jsonError(error instanceof Error ? error.message : "Action failed", 500);
  }
}
