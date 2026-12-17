import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { ADDRESS_VAR } from "@/lib/enginecore";
import { EnvPair, engineFailure } from "@/lib/engineapi";

const ADDRESS_MSG = "Address variables follow the app's addresses; change the address instead";

export async function PUT(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]/env">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, z.object({ vars: z.array(EnvPair).min(1).max(200) }));
  if ("error" in body) return body.error;
  if (body.data.vars.some((v) => ADDRESS_VAR.test(v.key))) return jsonError(ADDRESS_MSG, 400);
  try {
    const e = requireEngine();
    const service = await e.service(uuid);
    for (const { key, value } of body.data.vars) await e.setServiceEnv(uuid, key, value);
    audit({ actor: g.session.user, ip: g.ip, action: "catalogue_app.env_changed", target: service.name, detail: { set: body.data.vars.map((v) => v.key) } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]/env">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, z.object({ key: z.string().min(1).max(128) }));
  if ("error" in body) return body.error;
  if (ADDRESS_VAR.test(body.data.key)) return jsonError(ADDRESS_MSG, 400);
  try {
    const e = requireEngine();
    const service = await e.service(uuid);
    const found = (await e.serviceEnvs(uuid)).find((v) => v.key === body.data.key);
    if (!found) return jsonError("No such variable", 404);
    await e.deleteServiceEnv(uuid, found.uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "catalogue_app.env_changed", target: service.name, detail: { removed: [body.data.key] } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
