import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { listDatabases } from "@/lib/databases";
import { ENVIRONMENT, engineTarget, requireEngine } from "@/lib/engine";
import { CreateEngineDatabase, engineFailure } from "@/lib/engineapi";
import { DB_TYPES } from "@/lib/enginecore";

export async function POST(request: NextRequest) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, CreateEngineDatabase);
  if ("error" in body) return body.error;
  const input = body.data;
  if (!DB_TYPES[input.type].images.includes(input.image)) return jsonError("Pick a version from the list", 400);
  try {
    const e = requireEngine();
    // Names are shared with the older databases, whose studios use the same addresses.
    const taken = (await e.databases()).some((d) => d.name === input.name) || listDatabases().some((d) => d.name === input.name);
    if (taken) return jsonError(`A database called ${input.name} already exists`, 409);
    const { projectUuid, serverUuid } = await engineTarget(input.server);
    const created = await e.createDatabase(input.type, {
      server_uuid: serverUuid,
      project_uuid: projectUuid,
      environment_name: ENVIRONMENT,
      name: input.name,
      image: input.image,
      instant_deploy: true,
      ...(input.memoryMb > 0 ? { limits_memory: `${input.memoryMb}m` } : {}),
    });
    audit({ actor: g.session.user, ip: g.ip, action: "database.created", target: input.name, detail: { engine: true, type: input.type, image: input.image } });
    return NextResponse.json({ uuid: created.uuid });
  } catch (error) {
    return engineFailure(error);
  }
}
