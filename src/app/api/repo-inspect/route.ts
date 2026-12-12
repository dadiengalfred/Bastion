import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError, parseBody } from "@/lib/api";
import { InspectRepo, inspectRepo } from "@/lib/apps";

// Reads the repository once before it's created, so its variables can be filled in up front.
export async function POST(request: NextRequest) {
  const g = guard(request, "services:deploy");
  if (g instanceof NextResponse) return g;
  const body = await parseBody(request, InspectRepo);
  if ("error" in body) return body.error;
  try {
    return NextResponse.json(await inspectRepo(body.data));
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Couldn't read the repository", 400);
  }
}
