import { NextResponse, type NextRequest } from "next/server";
import { guard } from "@/lib/api";
import { attachTerminal } from "@/lib/terminal";
import { sseEvent } from "@/lib/terminalcore";

export const dynamic = "force-dynamic";

/**
 * The terminal's output as server-sent events. Keystrokes go up as separate POSTs, so this
 * needs no WebSocket server next to Next.js and no proxy changes.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/terminal/[id]/stream">) {
  const g = guard(request, "terminal:open");
  if (g instanceof NextResponse) return g;
  const { id } = await ctx.params;
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      let heartbeat: NodeJS.Timeout | undefined;
      let attached: { detach: () => void } | null = null;
      const send = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          open = false;
        }
      };
      attached = attachTerminal(id, g.session.user.id, (e) => {
        if (e.type === "output") send(sseEvent("output", e.data.toString("base64")));
        else {
          send(sseEvent("exit", String(e.code ?? "")));
          finish();
        }
      });
      if (!open) return;
      if (!attached) {
        send(sseEvent("gone", ""));
        controller.close();
        return;
      }
      // Proxies drop a quiet connection; a comment line every so often keeps it up.
      heartbeat = setInterval(() => send(": keep-alive\n\n"), 15_000);
      function finish() {
        if (!open) return;
        open = false;
        clearInterval(heartbeat);
        attached?.detach();
        try {
          controller.close();
        } catch {}
      }
      cleanup = finish;
      request.signal.addEventListener("abort", finish);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}

