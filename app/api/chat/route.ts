import { z } from "zod";
import { runAgent, type AgentState } from "@/lib/agent";
import { body, checkOrigin, currentUser, errorResponse } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const input = z.object({
  text:z.string().trim().min(1).max(1000),
  state:z.object({
    confirmation_id:z.string().max(200).optional(), high_value:z.boolean().optional(),
    pending_dish_id:z.string().max(100).optional(), pending_quantity:z.number().int().min(1).max(50).optional(),
    exclusions:z.array(z.string().max(60)).max(30).optional(), diet:z.enum(["veg","jain","eggetarian","nonveg"]).optional(),
    max_total:z.number().positive().max(100000).optional(), max_eta:z.number().positive().max(10000).optional(),
  }).optional()
});
export async function POST(request:Request) {
  try {
    checkOrigin(request);
    const user = await currentUser(request);
    const data = input.parse(await body(request));
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let open = true;
        const send = (event:unknown) => {
          if (open) { try { controller.enqueue(encoder.encode(JSON.stringify(event)+"\n")); } catch { open = false; } }
        };
        try {
          let reply = "";
          const result = await runAgent(user,data.text,data.state as AgentState,event => {
            if (event.type === "text") reply += event.text;
            else send(event);
          });
          for (const part of reply.match(/\S+\s*/g) ?? []) {
            send({ type:"text", text:part });
            await new Promise(resolve => setTimeout(resolve,12));
          }
          send({ type:"done", usage:result.usage });
        } catch { send({ type:"error", text:"The agent could not complete this request." }); }
        finally { if (open) controller.close(); }
      }
    });
    return new Response(stream,{ headers:{ "Content-Type":"application/x-ndjson; charset=utf-8", "Cache-Control":"no-store, no-transform", "X-Content-Type-Options":"nosniff" } });
  } catch (e) { return errorResponse(e); }
}
