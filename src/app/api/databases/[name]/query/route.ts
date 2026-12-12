import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { findDatabase, runQuery } from "@/lib/databases";

const Body = z.object({ input: z.string().trim().min(1, "Type a command first").max(20_000) });

export async function POST(request: NextRequest, ctx: RouteContext<"/api/databases/[name]/query">) {
  const g = guard(request, "databases:query");
  if (g instanceof NextResponse) return g;
  const d = findDatabase((await ctx.params).name);
  if (!d) return jsonError("No such database", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const result = await runQuery(d, body.data.input);
  // The first line is enough to tell what was run without copying whole datasets into the log.
  audit({
    actor: g.session.user,
    ip: g.ip,
    action: "database.query",
    target: d.name,
    detail: { input: body.data.input.split("\n")[0]?.slice(0, 160), ms: result.ms },
    ok: result.ok,
  });
  return NextResponse.json(result);
}
