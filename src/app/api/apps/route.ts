import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { CreateApp, createApp, queueDeploy } from "@/lib/apps";
import { audit } from "@/lib/audit";

export async function POST(request: NextRequest) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, CreateApp);
  if ("error" in body) return body.error;
  try {
    const app = createApp(body.data, g.session.user);
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "app.created",
      target: app.name,
      detail: { source: app.source, repo: app.repoUrl, image: app.image },
    });
    const deployment = queueDeploy(app, g.session.user, g.ip);
    audit({ actor: g.session.user, ip: g.ip, action: "app.deploy", target: app.name, detail: { deployment } });
    return NextResponse.json({ name: app.name, deployment });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not create the app", 400);
  }
}
