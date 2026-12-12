import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody } from "@/lib/api";
import { findApp, linkDatabase } from "@/lib/apps";
import { audit } from "@/lib/audit";
import { findDatabase } from "@/lib/databases";

const Body = z.object({
  database: z.string().max(40),
  // Only for frameworks that take one connection URL; Laravel gets its DB_* keys.
  key: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "That isn't a valid variable name").optional(),
  ),
});

export async function POST(request: NextRequest, ctx: RouteContext<"/api/apps/[name]/env/link">) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const app = findApp((await ctx.params).name);
  if (!app) return jsonError("No such app", 404);
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const database = findDatabase(body.data.database);
  if (!database) return jsonError("No such database", 404);
  const keys = linkDatabase(app, database, body.data.key);
  audit({ actor: g.session.user, ip: g.ip, action: "app.env_updated", target: app.name, detail: { linked: database.name } });
  return NextResponse.json({ keys });
}
