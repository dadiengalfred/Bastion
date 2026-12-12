import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { CreateDatabase, createDatabase } from "@/lib/databases";

export async function POST(request: NextRequest) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, CreateDatabase);
  if ("error" in body) return body.error;
  try {
    const created = await createDatabase(body.data, g.session.user, g.ip);
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "database.created",
      target: created.name,
      detail: { engine: created.engine, version: created.version, memoryMb: created.memoryMb },
    });
    return NextResponse.json({ name: created.name });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not create the database", 400);
  }
}
