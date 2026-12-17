import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { domainParts } from "@/lib/domaincore";
import { engineContext, forgetServedHosts, hostTaken, requireEngine } from "@/lib/engine";
import { DomainList, engineFailure } from "@/lib/engineapi";
import { fromEngineDomains, serverOf, toEngineDomains } from "@/lib/enginecore";

/** Replaces the service's address list. New addresses take effect on the next deploy. */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]/domains">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, DomainList);
  if ("error" in body) return body.error;
  const hosts = [...new Set(body.data.hosts)];
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    const before = fromEngineDomains(app.fqdn);
    for (const host of hosts.filter((h) => !before.includes(h))) {
      if (!domainParts(host)) return jsonError(`${host} doesn't end in a real domain suffix (like .com or .co.uk)`, 400);
      const taken = await hostTaken(host, uuid);
      if (taken) return jsonError(taken, 409);
    }
    const here = (await engineContext()).serverUuid;
    await e.updateApp(uuid, { domains: toEngineDomains(hosts, (serverOf(app) ?? here) !== here) });
    forgetServedHosts();
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "app.domains_changed",
      target: app.name,
      detail: { added: hosts.filter((h) => !before.includes(h)), removed: before.filter((h) => !hosts.includes(h)) },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
