import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { serverKeyName } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";
import { refuseLocal, ServerName } from "@/lib/serverapi";

const Settings = z.object({
  name: ServerName.optional(),
  description: z.string().trim().max(200).optional(),
  concurrentBuilds: z.coerce.number().int().min(1).max(16).optional(),
});

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Settings);
  if ("error" in body) return body.error;
  try {
    const refused = await refuseLocal(uuid);
    if (refused) return refused;
    const e = requireEngine();
    const server = await e.server(uuid);
    const { name, description, concurrentBuilds } = body.data;
    await e.updateServer(uuid, {
      ...(name !== undefined ? { name } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(concurrentBuilds !== undefined ? { concurrent_builds: concurrentBuilds } : {}),
    });
    audit({ actor: g.session.user, ip: g.ip, action: "server.changed", target: server.name, detail: body.data });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

const Delete = z.object({ confirmName: z.string().max(100), confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Delete);
  if ("error" in body) return body.error;
  try {
    const refused = await refuseLocal(uuid);
    if (refused) return refused;
    const e = requireEngine();
    const server = await e.server(uuid);
    if (body.data.confirmName !== server.name) return jsonError("The name doesn't match", 400);
    const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
    if (denied) return denied;
    // Removing a server never deletes what runs on it as a side effect; that's done app by app.
    const resources = await e.serverResources(uuid).catch(() => []);
    if (resources.length > 0) return jsonError(`Delete the ${resources.length} service(s) and database(s) on ${server.name} first`, 409);
    await e.deleteServer(uuid);
    const key = (await e.keys()).find((k) => k.name === serverKeyName(uuid));
    if (key) await e.deleteKey(key.uuid).catch(() => undefined);
    audit({ actor: g.session.user, ip: g.ip, action: "server.removed", target: server.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

/** Polled while a server is being set up. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  try {
    const server = await requireEngine().server((await ctx.params).uuid);
    return NextResponse.json({
      reachable: !!(server.is_reachable ?? server.settings?.is_reachable),
      usable: !!(server.is_usable ?? server.settings?.is_usable),
    });
  } catch (error) {
    return engineFailure(error);
  }
}
