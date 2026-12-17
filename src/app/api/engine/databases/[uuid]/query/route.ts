import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { runInContainer } from "@/lib/databases";
import { ELSEWHERE, engineDatabase } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";
import { DB_TYPES } from "@/lib/enginecore";

const Body = z.object({ input: z.string().trim().min(1, "Type a command first").max(20_000) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/query">) {
  const g = guard(request, "databases:query");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const { db, type, conn, here } = await engineDatabase((await ctx.params).uuid);
    if (!here) return jsonError(ELSEWHERE, 400);
    const consoleKind = type ? DB_TYPES[type].console : null;
    if (!consoleKind || !conn) return jsonError("This database type has no console here yet", 400);
    const result = await runInContainer(consoleKind, db.uuid, conn, body.data.input);
    // The first line is enough to tell what was run without copying whole datasets into the log.
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "database.query",
      target: db.name,
      detail: { input: body.data.input.split("\n")[0]?.slice(0, 160), ms: result.ms },
      ok: result.ok,
    });
    return NextResponse.json(result);
  } catch (error) {
    return engineFailure(error);
  }
}
