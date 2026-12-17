import { NextResponse, type NextRequest } from "next/server";
import { guard, jsonError } from "@/lib/api";
import { DUMP_NAME, MAX_UPLOAD_BYTES, saveUpload } from "@/lib/uploads";

// Receives a backup file for a restore. The restore itself is a separate, confirmed step.
export async function POST(request: NextRequest) {
  const g = guard(request, "databases:manage");
  if (g instanceof NextResponse) return g;
  const name = request.headers.get("x-file-name") ?? "";
  if (!DUMP_NAME.test(name)) return jsonError("Use a database dump: .sql, .dump, .gz, .tar, .archive and similar", 400);
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_UPLOAD_BYTES) return jsonError("The file is larger than 10 GB", 413);
  if (!request.body) return jsonError("No file received", 400);
  try {
    return NextResponse.json(await saveUpload(request.body));
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Upload failed", 400);
  }
}
