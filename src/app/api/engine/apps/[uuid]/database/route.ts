import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { engineDatabase, requireEngine } from "@/lib/engine";
import { EnvKey, engineFailure } from "@/lib/engineapi";
import { DB_TYPES, serverOf } from "@/lib/enginecore";
import { databaseVars } from "@/lib/envtemplate";

const Body = z.object({
  database: z.string().min(1).max(64),
  style: z.enum(["url", "laravel"]),
  key: EnvKey.optional(),
});

/** Wires an engine database into a service's variables; the password never reaches the browser. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/apps/[uuid]/database">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const { uuid } = await ctx.params;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  try {
    const e = requireEngine();
    const app = await e.application(uuid);
    const { db, type, conn } = await engineDatabase(body.data.database);
    if (!type || !conn) return jsonError("The engine didn't return this database's connection details", 502);
    // Private addresses only work between containers on the same machine.
    if (serverOf(app) !== serverOf(db)) return jsonError("The service and the database run on different servers", 400);
    // Redis-compatible stores share Redis's variable names; ClickHouse only takes a URL.
    const kind = DB_TYPES[type].studio ?? DB_TYPES[type].console;
    const framework = body.data.style === "laravel" ? "laravel" : null;
    const vars = kind
      ? databaseVars(framework, kind, conn, conn.host, conn.port, conn.url, body.data.key)
      : { [body.data.key ?? "DATABASE_URL"]: conn.url };
    for (const [key, value] of Object.entries(vars)) await e.setEnv(uuid, key, value);
    audit({
      actor: g.session.user,
      ip: g.ip,
      action: "app.database_linked",
      target: app.name,
      detail: { database: db.name, keys: Object.keys(vars) },
    });
    return NextResponse.json({ keys: Object.keys(vars) });
  } catch (error) {
    return engineFailure(error);
  }
}
