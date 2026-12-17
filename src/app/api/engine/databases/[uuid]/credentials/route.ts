import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, jsonError, parseBody, stepUp } from "@/lib/api";
import { audit } from "@/lib/audit";
import { engineDatabase } from "@/lib/engine";
import { engineFailure } from "@/lib/engineapi";

const Body = z.object({ confirmPassword: z.string().max(1000), code: z.string().max(40).optional() });

// Passwords are shown only after re-confirming identity, and every reveal is audited.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/engine/databases/[uuid]/credentials">) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const denied = await stepUp(g, body.data.confirmPassword, body.data.code);
  if (denied) return denied;
  try {
    const { db, conn } = await engineDatabase((await ctx.params).uuid);
    if (!conn) return jsonError("The engine didn't return this database's connection details", 502);
    audit({ actor: g.session.user, ip: g.ip, action: "database.credentials_revealed", target: db.name });
    return NextResponse.json({ internalUrl: conn.url, externalUrl: db.external_db_url ?? null, password: conn.password });
  } catch (error) {
    return engineFailure(error);
  }
}
