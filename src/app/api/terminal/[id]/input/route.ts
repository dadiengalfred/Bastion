import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { writeTerminal } from "@/lib/terminal";
import { TerminalInput } from "@/lib/terminalcore";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/terminal/[id]/input">) {
  const g = guard(request, "terminal:open");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, TerminalInput);
  if ("error" in body) return body.error;
  const { id } = await ctx.params;
  if (!writeTerminal(id, g.session.user.id, body.data.data)) return jsonError("That terminal has closed", 410);
  return new NextResponse(null, { status: 204 });
}
