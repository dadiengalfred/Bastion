import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";

const Body = z.object({ action: z.enum(["start", "stop", "restart"]) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]/action">) {
  const g = guard(request, "services:operate");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const service = await e.service(uuid);
    await e[body.data.action]("services", uuid);
    audit({ actor: g.session.user, ip: g.ip, action: `catalogue_app.${body.data.action}`, target: service.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
