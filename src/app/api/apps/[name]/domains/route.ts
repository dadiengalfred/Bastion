import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { findApp } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { Hostname } from "@/lib/domaincore";
import { addDomain } from "@/lib/domains";

const Body = z.object({ hostname: Hostname, withWww: z.boolean().optional() });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/domains">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const added = await addDomain(app, body.data.hostname, g.session.user.username, { withWww: body.data.withWww });
    audit({ actor: g.session.user, ip: g.ip, action: "domain.added", target: app.name, detail: { domains: added } });
    return NextResponse.json({ added });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not add the domain", 400);
  }
}
