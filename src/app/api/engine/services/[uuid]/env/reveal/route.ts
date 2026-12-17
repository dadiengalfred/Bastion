import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { ADDRESS_VAR, resolveReference } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";

const Body = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

// Catalogue apps generate their own admin logins and passwords; they're shown only after
// re-confirming identity, and every reveal is audited.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/services/[uuid]/env/reveal">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  try {
    const { uuid } = await ctx.params;
    const e = requireEngine();
    const service = await e.service(uuid);
    const all = await e.serviceEnvs(uuid);
    const raw = new Map(all.map((v) => [v.key, typeof v.real_value === "string" ? v.real_value : (v.value ?? "")]));
    // Templates point one variable at another ("$SERVICE_PASSWORD_POSTGRES"); show the value it resolves to.
    const vars = all
      .filter((v) => !ADDRESS_VAR.test(v.key))
      .map((v) => ({ key: v.key, value: resolveReference(raw.get(v.key) ?? "", raw) }));
    audit({ actor: g.session.user, ip: g.ip, action: "catalogue_app.env_revealed", target: service.name });
    return NextResponse.json({ vars });
  } catch (error) {
    return engineFailure(error);
  }
}
