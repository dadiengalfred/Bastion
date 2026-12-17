import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody } from "@/lib/api";
import { AlertPrefs } from "@/lib/alertcore";
import { setAlertPrefs } from "@/lib/users";

const Body = z.object({ alerts: AlertPrefs });

export async function PUT(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  setAlertPrefs(g.session.user.id, body.data.alerts);
  return NextResponse.json({ ok: true });
}
