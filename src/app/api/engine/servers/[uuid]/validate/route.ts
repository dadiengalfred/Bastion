import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { refuseLocal } from "@/lib/serverapi";

/** Connects over SSH and, where missing, installs Docker and starts the server's web proxy. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]/validate">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  try {
    const refused = await refuseLocal(uuid);
    if (refused) return refused;
    const e = requireEngine();
    const server = await e.server(uuid);
    await e.validateServer(uuid, true);
    audit({ actor: g.session.user, ip: g.ip, action: "server.setup", target: server.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
