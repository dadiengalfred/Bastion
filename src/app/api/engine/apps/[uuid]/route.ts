import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { forgetServedHosts, requireEngine } from "@/lib/engine";
import { engineFailure, ServiceSettings, settingsToEngine } from "@/lib/engineapi";

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, ServiceSettings);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    const patch = settingsToEngine(body.data);
    if (Object.keys(patch).length === 0) return jsonError("Nothing to change", 400);
    await e.updateApp(uuid, patch);
    audit({ actor: g.session.user, ip: g.ip, action: "app.updated", target: app.name, detail: { fields: Object.keys(body.data) } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

const DeleteBody = z.object({
  confirmName: z.string(),
  confirmPassword: z.string().max(1000),
  code: z.string().max(40).optional(),
});

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, DeleteBody);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    if (body.data.confirmName !== app.name) return jsonError("Type the service name exactly to confirm", 400);
    const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
    if (denied) return denied;
    await e.deleteApp(uuid);
    forgetServedHosts();
    audit({ actor: g.session.user, ip: g.ip, action: "app.deleted", target: app.name, detail: { engine: true } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
