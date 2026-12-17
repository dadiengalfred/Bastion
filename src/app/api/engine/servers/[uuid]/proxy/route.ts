import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { refuseLocal } from "@/lib/serverapi";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]/proxy">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  try {
    const refused = await refuseLocal(uuid);
    if (refused) return refused;
    const e = requireEngine();
    const server = await e.server(uuid);
    await e.restartProxy(uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "server.proxy_restarted", target: server.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
