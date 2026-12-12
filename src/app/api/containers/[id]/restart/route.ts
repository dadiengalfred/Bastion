import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { listContainers, restartContainer } from "@/lib/docker";
import { isProtected } from "@/lib/settings";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/containers/[id]/restart">) {
  const g = guard(request, "containers:restart");
  if (g instanceof NextResponse) return g;

  const { id } = await ctx.params;
  const container = (await listContainers()).find((c) => c.id === id);
  if (!container) return jsonError("No such container", 404);
  const target = container.service ? `${container.project}/${container.service}` : container.name;
  if (isProtected(container)) {
    audit({ actor: g.session.user, ip: g.ip, action: "container.restart_blocked", target, ok: false });
    return jsonError("This service is protected. An owner can change that under Security.", 423);
  }
  try {
    await restartContainer(id);
    audit({ actor: g.session.user, ip: g.ip, action: "container.restart", target });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(`restart ${id} failed`, err);
    audit({ actor: g.session.user, ip: g.ip, action: "container.restart", target, ok: false });
    return jsonError("Restart failed", 500);
  }
}
