import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { findApp } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { Hostname } from "@/lib/domaincore";
import { removeDomain, updateDomain } from "@/lib/domains";

const Patch = z.object({ redirectTo: Hostname.nullable().optional(), primary: z.literal(true).optional() });

async function load(ctx: RouteContext<"/api/apps/[name]/domains/[host]">) {
  const { name, host } = await ctx.params;
  const parsed = Hostname.safeParse(decodeURIComponent(host));
  return { app: findApp(name), host: parsed.success ? parsed.data : null };
}

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/domains/[host]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { app, host } = await load(ctx);
  if (!app || !host) return jsonError("No such domain", 404);
  const body = await parseBody(request, Patch);
  if ("error" in body) return body.error;
  try {
    await updateDomain(app, host, body.data);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not change the domain", 400);
  }
  audit({ actor: g.session.user, ip: g.ip, action: "domain.updated", target: app.name, detail: { domain: host, ...body.data } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/domains/[host]">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { app, host } = await load(ctx);
  if (!app || !host) return jsonError("No such domain", 404);
  try {
    await removeDomain(app, host);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not remove the domain", 400);
  }
  audit({ actor: g.session.user, ip: g.ip, action: "domain.removed", target: app.name, detail: { domain: host } });
  return NextResponse.json({ ok: true });
}
