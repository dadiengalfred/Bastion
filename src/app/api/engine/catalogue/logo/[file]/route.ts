import { type NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api";
import { catalogueLogo } from "@/lib/catalogue";
import { darkenWhiteSvg } from "@/lib/enginecore";

const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

export async function GET(request: NextRequest, ctx: RouteContext<"/api/engine/catalogue/logo/[file]">) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  const { file } = await ctx.params;
  const data = await catalogueLogo(file);
  if (!data) return new NextResponse(null, { status: 404 });
  const svg = file.toLowerCase().endsWith(".svg");
  const body = svg ? darkenWhiteSvg(data.toString("utf8")) : new Uint8Array(data);
  return new NextResponse(body, {
    headers: {
      "Content-Type": TYPES[file.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream",
      // Logos come from third-party projects; an SVG opened directly must not run script on the panel's origin.
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
