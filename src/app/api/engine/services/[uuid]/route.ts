import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { forgetServedHosts, requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";

const Body = z.object({
  confirmName: z.string().max(100),
  keepData: z.boolean().default(false),
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
});

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const service = await e.service(uuid);
    if (body.data.confirmName !== service.name) return jsonError("The name doesn't match", 400);
    const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
    if (denied) return denied;
    await e.deleteService(uuid, body.data.keepData);
    forgetServedHosts();
    audit({ actor: g.session.user, ip: g.ip, action: "catalogue_app.deleted", target: service.name, detail: { keepData: body.data.keepData } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
