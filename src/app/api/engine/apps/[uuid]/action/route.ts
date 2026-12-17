import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requireEngine } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import type { Action } from "@/lib/permissions";

const Body = z.object({ action: z.enum(["deploy", "rebuild", "start", "stop", "restart", "cancel"]), deployment: z.string().optional() });

// Start/stop/restart are day-to-day operations; building new code needs the deploy permission.
const NEEDS: Record<z.infer<typeof Body>["action"], Action> = {
  deploy: "services:deploy",
  rebuild: "services:deploy",
  cancel: "services:deploy",
  start: "services:operate",
  stop: "services:operate",
  restart: "services:operate",
};

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]/action">) {
  const peek = await request.clone().json().catch(() => null);
  const action = Body.safeParse(peek).data?.action ?? "deploy";
  const g = guard(request, NEEDS[action]);
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    let deployment: string | null = null;
    if (body.data.action === "deploy" || body.data.action === "rebuild") {
      const r = await e.deploy(uuid, body.data.action === "rebuild");
      deployment = r.deployments[0]?.deployment_uuid ?? null;
    } else if (body.data.action === "cancel") {
      if (body.data.deployment) await e.cancelDeployment(body.data.deployment);
    } else {
      await e[body.data.action]("applications", uuid);
    }
    audit({ actor: g.session.user, ip: g.ip, action: `app.${body.data.action}`, target: app.name });
    return NextResponse.json({ ok: true, deployment });
  } catch (error) {
    return engineFailure(error);
  }
}
