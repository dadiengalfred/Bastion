import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { closeTerminal } from "@/lib/terminal";

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/terminal/[id]">) {
  const g = guard(request, "terminal:open");
  if (g instanceof NextResponse) return g;
  const { id } = await ctx.params;
  const closed = closeTerminal(id, g.session.user.id);
  if (!closed) return jsonError("That terminal is already closed", 404);
  audit({ actor: g.session.user, ip: g.ip, action: "terminal.closed", target: closed.label });
  return NextResponse.json({ ok: true });
}
