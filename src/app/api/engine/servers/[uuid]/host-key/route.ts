import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { refuseLocal } from "@/lib/serverapi";

const Body = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

// Forgetting the remembered host key means trusting whatever answers next, so it needs step-up.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/servers/[uuid]/host-key">) {
  const g = guard(request, "servers:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  const { uuid } = await ctx.params;
  try {
    const refused = await refuseLocal(uuid);
    if (refused) return refused;
    const e = requireEngine();
    const server = await e.server(uuid);
    await e.resetHostKey(uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "server.host_key_reset", target: server.name });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
