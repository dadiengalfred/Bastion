import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { EnvPair, engineFailure } from "@/lib/engineapi";

/** Values never come back to the browser; the page only lists names. */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]/env">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, z.object({ vars: z.array(EnvPair).min(1).max(200) }));
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    for (const { key, value } of body.data.vars) await e.setEnv(uuid, key, value);
    audit({ actor: g.session.user, ip: g.ip, action: "app.env_changed", target: app.name, detail: { set: body.data.vars.map((v) => v.key) } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]/env">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, z.object({ key: z.string().min(1).max(128) }));
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    const found = (await e.envs(uuid)).find((v) => v.key === body.data.key);
    if (!found) return jsonError("No such variable", 404);
    await e.deleteEnv(uuid, found.uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "app.env_changed", target: app.name, detail: { removed: [body.data.key] } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
