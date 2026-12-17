import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { listApps } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { catalogueEntry } from "@/lib/catalogue";
import { ENVIRONMENT, engineTarget, forgetServedHosts, hostTaken, requireEngine } from "@/lib/engine";
import { planComponentHosts } from "@/lib/enginecore";
import { engineFailure, ServiceName } from "@/lib/engineapi";

const Body = z.object({
  template: z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/),
  name: ServiceName,
  server: z.string().regex(/^[a-z0-9]{8,40}$/).nullable().optional(),
});

/** Installs a ready-made app from the engine's catalogue, gives it readable addresses, and starts it. */
export async function POST(request: NextRequest) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const { template, name } = body.data;
  let uuid: string | null = null;
  try {
    const entry = await catalogueEntry(template);
    if (!entry) return jsonError("That app isn't in the catalogue", 400);
    const e = requireEngine();
    const [apps, services] = await Promise.all([e.applications(), e.services()]);
    if ([...apps, ...services].some((x) => x.name === name) || listApps().some((a) => a.name === name)) {
      return jsonError(`A service named ${name} already exists`, 409);
    }
    const target = await engineTarget(body.data.server);
    const domain = target.domain;
    if (domain) {
      const taken = await hostTaken(`${name}.${domain}`, null);
      if (taken) return jsonError(taken, 409);
    }
    const { projectUuid, serverUuid } = target;
    uuid = (
      await e.createService({
        type: template,
        name,
        project_uuid: projectUuid,
        server_uuid: serverUuid,
        environment_name: ENVIRONMENT,
        instant_deploy: false,
      })
    ).uuid;
    if (domain) {
      const created = await e.service(uuid);
      for (const plan of planComponentHosts(name, domain, created.applications ?? [], !target.local)) {
        if (await hostTaken(plan.host, uuid)) continue;
        await e.updateServiceComponent(uuid, plan.uuid, { url: plan.url });
      }
      forgetServedHosts();
    }
    await e.start("services", uuid);
    audit({ actor: g.session.user, ip: g.ip, action: "catalogue_app.created", target: name, detail: { template } });
    return NextResponse.json({ uuid });
  } catch (error) {
    // Once it exists, send the user to it rather than leave an app they can't see.
    if (uuid) {
      audit({ actor: g.session.user, ip: g.ip, action: "catalogue_app.created", target: name, detail: { template }, ok: false });
      return NextResponse.json({ uuid, warning: error instanceof Error ? error.message : "Setup didn't finish" });
    }
    return engineFailure(error);
  }
}
