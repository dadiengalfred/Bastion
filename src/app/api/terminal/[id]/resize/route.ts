import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { resizeTerminal } from "@/lib/terminal";
import { TerminalResize } from "@/lib/terminalcore";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/terminal/[id]/resize">) {
  const g = guard(request, "terminal:open");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, TerminalResize);
  if ("error" in body) return body.error;
  const { id } = await ctx.params;
  if (!resizeTerminal(id, g.session.user.id, body.data.cols, body.data.rows)) return jsonError("That terminal has closed", 410);
  return new NextResponse(null, { status: 204 });
}
