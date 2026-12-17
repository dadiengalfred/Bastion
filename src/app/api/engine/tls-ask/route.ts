import { type NextRequest, NextResponse } from "next/server";
import { HOSTNAME_RULE } from "@/lib/domaincore";
import { engineServes } from "@/lib/engine";

// Caddy calls this on 127.0.0.1 before issuing a certificate for an app's address. Next fills in
// X-Forwarded-For with the socket address, so a direct call shows loopback there; anything that came
// through Caddy's public sites shows the visitor's address instead (Caddy overwrites what clients
// send) and is refused, so the route can't be used to probe which names are hosted.
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/;

export async function GET(request: NextRequest) {
  const hops = (request.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  if (!hops.every((h) => LOOPBACK.test(h))) return new NextResponse(null, { status: 404 });
  const domain = (request.nextUrl.searchParams.get("domain") ?? "").toLowerCase();
  if (!HOSTNAME_RULE.test(domain)) return new NextResponse(null, { status: 400 });
  try {
    return new NextResponse(null, { status: (await engineServes(domain)) ? 200 : 404 });
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}
