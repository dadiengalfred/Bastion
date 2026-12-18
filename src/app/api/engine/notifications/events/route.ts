import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { guard, parseBody } from "@/lib/api";
import { audit } from "@/lib/audit";
import { eventSwitches } from "@/lib/notifycore";
import { saveChosenEvents } from "@/lib/notify";
import { requireEngine } from "@/lib/engine";
import { CHANNELS, NOTIFY_EVENTS } from "@/lib/enginecore";
import { engineFailure } from "@/lib/engineapi";

const ids = NOTIFY_EVENTS.map((e) => e.id) as [string, ...string[]];
const Body = z.object({ events: z.array(z.enum(ids)).max(ids.length) });

/** Saves which alerts are wanted and applies the list to every channel. */
export async function PATCH(request: NextRequest) {
  const g = guard(request, "notifications:manage");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, Body);
  if ("error" in body) return body.error;
  const events = [...new Set(body.data.events)];
  try {
    const e = requireEngine();
    for (const c of CHANNELS) await e.updateChannel(c, eventSwitches(c, events));
    saveChosenEvents(events);
    audit({ actor: g.session.user, ip: g.ip, action: "notify.events", target: "notifications", detail: { events } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return engineFailure(error);
  }
}
