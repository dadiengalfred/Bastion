import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { CreateApp, createApp, deleteApp, findApp, linkDatabase, linkMail, parseEnvText, queueDeploy, setEnv } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { createDatabase, findDatabase } from "@/lib/databases";
import { ENGINE_SPECS, isEngine } from "@/lib/engines";

export async function POST(request: NextRequest) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, CreateApp);
  if ("error" in body) return body.error;
  const input = body.data;

  const parsed = parseEnvText(input.envText ?? "");
  if ("error" in parsed) return jsonError(parsed.error, 400);
  const choice = input.database ?? null;
  const newEngine = choice?.startsWith("new:") ? choice.slice(4) : null;
  if (newEngine && !isEngine(newEngine)) return jsonError("Unknown database type", 400);
  const existing = choice && !newEngine ? findDatabase(choice) : null;
  if (choice && !newEngine && !existing) return jsonError("That database doesn't exist", 400);
  const newName = `${input.name}-db`.slice(0, 32);
  if (newEngine && findDatabase(newName)) return jsonError(`A database called ${newName} already exists. Pick it from the list instead.`, 400);

  let app: ReturnType<typeof createApp>;
  try {
    app = createApp(input, g.session.user);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not create the app", 400);
  }
  try {
    if (Object.keys(parsed.vars).length) setEnv(app, parsed.vars);
    let database = existing;
    if (newEngine && isEngine(newEngine)) {
      const spec = ENGINE_SPECS[newEngine];
      database = await createDatabase(
        { name: newName, engine: newEngine, version: spec.versions[0] ?? "", memoryMb: spec.defaultMemoryMb },
        g.session.user,
        g.ip,
      );
      audit({ actor: g.session.user, ip: g.ip, action: "database.created", target: newName, detail: { engine: newEngine, for: app.name } });
    }
    if (database) linkDatabase(app, database);
    if (input.mail) linkMail(app, Object.keys(parsed.vars));
  } catch (error) {
    // Nothing deployed yet: undo the half-made app so the form can simply be submitted again.
    await deleteApp(app).catch(() => undefined);
    return jsonError(error instanceof Error ? error.message : "Could not set up the app", 400);
  }

  const created = findApp(app.name) ?? app;
  audit({
    actor: g.session.user,
    ip: g.ip,
    action: "app.created",
    target: created.name,
    detail: { source: created.source, repo: created.repoUrl, image: created.image },
  });
  const deployment = queueDeploy(created, g.session.user, g.ip);
  audit({ actor: g.session.user, ip: g.ip, action: "app.deploy", target: created.name, detail: { deployment } });
  return NextResponse.json({ name: created.name, deployment });
}
