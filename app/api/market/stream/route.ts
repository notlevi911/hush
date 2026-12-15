import { z } from "zod";
import { marketSchema } from "@/lib/hush/order";
import { PERIOD_KEYS } from "@/lib/hush/workspace";
import { geckoStream } from "@/lib/providers/gecko-stream";
import { json } from "@/lib/providers/route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const query = z.object({ market: marketSchema, period: z.enum(PERIOD_KEYS) });

export function GET(request: Request) {
  const result = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!result.success) return json({ error: { code: "invalid_input", message: "Choose a supported market and interval." } }, 400);
  const { market, period } = result.data;
  const encoder = new TextEncoder();
  let release = () => {};
  let closed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let onAbort: (() => void) | undefined;
  function stop() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    if (onAbort) request.signal.removeEventListener("abort", onAbort);
    release();
  }
  const stream = new ReadableStream({
    start(controller) {
      onAbort = () => { stop(); controller.close(); };
      if (request.signal.aborted) { onAbort(); return; }
      request.signal.addEventListener("abort", onAbort, { once: true });
      release = geckoStream.subscribe(market, period, event => {
        if (closed) return;
        // A stalled client can reconnect and backfill from REST.
        if ((controller.desiredSize ?? 0) < -50) {
          stop();
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      });
      if (closed) { release(); return; }
      timer = setInterval(() => {
        if (!closed && (controller.desiredSize ?? 0) > 0) controller.enqueue(encoder.encode(": keepalive\n\n"));
      }, 12000);
      timer.unref();
    },
    cancel: stop,
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
