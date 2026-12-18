import { type NextRequest, NextResponse } from "next/server";
import { env } from "@/lib/env";

const MAX_BODY = 5 * 1024 * 1024;
const PASS = ["x-github-delivery", "x-github-event", "x-github-hook-id", "x-github-hook-installation-target-id", "x-github-hook-installation-target-type", "x-hub-signature-256", "content-type", "user-agent"];

/**
 * GitHub's push events for connected apps. The engine only listens on localhost, so the panel
 * passes them through unchanged; the engine checks the signature against the app's secret.
 */
export async function POST(request: NextRequest) {
  const api = env().COOLIFY_API_URL;
  if (!api) return NextResponse.json({ error: "Not available" }, { status: 404 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const headers = new Headers();
  for (const h of PASS) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  try {
    const res = await fetch(new URL("/webhooks/source/github/events", api), {
      method: "POST",
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    return new NextResponse(await res.text(), { status: res.status, headers: { "content-type": "text/plain" } });
  } catch {
    return NextResponse.json({ error: "The deployment engine didn't answer" }, { status: 502 });
  }
}
