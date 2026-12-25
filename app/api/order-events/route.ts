import { currentUser, errorResponse } from "@/lib/http";
import { trackOrder } from "@/lib/commerce";
import { AppError } from "@/lib/types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;
export async function GET(request:Request) {
  try {
    const user = await currentUser(request);
    const id = new URL(request.url).searchParams.get("order_id");
    if (!id || id.length > 100) throw new AppError("Order ID required.");
    await trackOrder(user,id);
    const encoder = new TextEncoder();
    let timer:ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    const stream = new ReadableStream({
      async start(controller) {
        let last = "", polling = false;
        const stop = () => { if (!stopped) { stopped = true; if (timer) clearInterval(timer); try { controller.close(); } catch {} } };
        request.signal.addEventListener("abort",stop,{once:true});
        const poll = async () => {
          if (stopped || polling) return;
          polling = true;
          try {
            const order = await trackOrder(user,id);
            if (order.status !== last) {
              last = order.status;
              controller.enqueue(encoder.encode(`event: status\ndata: ${JSON.stringify({order_id:id,status:last})}\n\n`));
            }
            if (["DELIVERED","CANCELLED"].includes(last)) stop();
          } catch { stop(); } finally { polling = false; }
        };
        timer = setInterval(poll,5000);
        await poll();
      },
      cancel() { stopped = true; if (timer) clearInterval(timer); }
    });
    return new Response(stream,{headers:{ "Content-Type":"text/event-stream", "Cache-Control":"no-cache, no-transform", "X-Accel-Buffering":"no" }});
  } catch (e) { return errorResponse(e); }
}
