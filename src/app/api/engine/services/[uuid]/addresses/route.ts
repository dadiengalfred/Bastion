import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { Hostname } from "@/lib/domaincore";
import { engineContext, forgetServedHosts, hostTaken, requireEngine } from "@/lib/engine";
import { componentPort, serverOf } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";

const Body = z.object({ component: z.string().min(1).max(64), host: Hostname });

/** Gives one web component a new address. It takes effect on the next restart. */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]/addresses">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const service = await e.service(uuid);
    const component = service.applications?.find((c) => c.uuid === body.data.component);
    if (!component) return jsonError("No such part of this app", 404);
    const taken = await hostTaken(body.data.host, uuid);
    if (taken) return jsonError(taken, 409);
    const port = componentPort(component.url);
    const here = (await engineContext()).serverUuid;
    const scheme = (serverOf(service) ?? here) === here ? "http" : "https";
    await e.updateServiceComponent(uuid, component.uuid, { url: `${scheme}://${body.data.host}${port ? `:${port}` : ""}` });
    forgetServedHosts();
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "catalogue_app.address_changed",
      target: service.name,
      detail: { component: component.name, host: body.data.host },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
