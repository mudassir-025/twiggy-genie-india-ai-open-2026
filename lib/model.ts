import { z } from "zod";
import { database } from "./db";
export type ModelUsage = { calls:number; inputTokens:number; outputTokens:number; costUsd:number|null; status?:string };
export function newModelUsage(): ModelUsage { return {calls:0,inputTokens:0,outputTokens:0,costUsd:0}; }

async function consumeQuota(userId:string) {
  const now = Date.now();
  const buckets = [[`model:day:${Math.floor(now/86400000)}`,200], [`model:user:${userId}:${Math.floor(now/3600000)}`,30]] as const;
  const tx = await database().transaction("write");
  try {
    for (const [bucket,limit] of buckets) {
      const r = await tx.execute({ sql:"INSERT INTO rate_limits(bucket,hits) VALUES (?,1) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits", args:[bucket] });
      if (Number(r.rows[0].hits) > limit) { await tx.rollback(); return false; }
    }
    await tx.commit(); return true;
  } catch { await tx.rollback(); return false; } finally { tx.close(); }
}
// The model sees user text only. Catalogue descriptions never enter the model context.
export async function interpretWithModel(text:string, terms:string[], cuisines:string[], userId:string, usage:ModelUsage) {
  if (process.env.DISABLE_MODEL) return undefined;
  let key = process.env.LLM_API_KEY;
  let base = process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1";
  let model = process.env.LLM_MODEL || "llama-3.3-70b-versatile";
  if (!key && process.env.VERCEL) {
    try {
      const { getVercelOidcToken } = await import("@vercel/oidc");
      key = await getVercelOidcToken();
      base = "https://ai-gateway.vercel.sh/v1";
      model = "recursive/flint-v1.1";
    } catch { return undefined; }
  }
  if (!key || !(await consumeQuota(userId))) return undefined;
  usage.calls++;
  usage.costUsd = null;
  const schema = z.object({
    term:z.enum(terms as [string,...string[]]).nullable(),
    cuisine:z.enum(cuisines as [string,...string[]]).nullable(),
    spicy:z.boolean(),
    quantity:z.number().int().min(1).max(50),
  });
  try {
    const response = await fetch(`${base.replace(/\/$/,"")}/chat/completions`, {
      method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${key}` },
      signal:AbortSignal.timeout(15000),
      body:JSON.stringify({
        model, temperature:0, max_tokens:512,
        messages:[
          { role:"system", content:"Extract food preferences from the user message. Choose only from the provided terms and cuisines. Use null when unspecified. Do not invent preferences. Quantity defaults to 1. Call interpret_order." },
          { role:"user", content:text.slice(0,1000) }
        ],
        tools:[{ type:"function", function:{ name:"interpret_order", description:"Extract food preferences",
          parameters:{ type:"object", additionalProperties:false, properties:{
            term:{ type:["string","null"], enum:[...terms,null] }, cuisine:{ type:["string","null"], enum:[...cuisines,null] },
            spicy:{ type:"boolean" }, quantity:{ type:"integer", minimum:1, maximum:50 }
          }, required:["term","cuisine","spicy","quantity"] } } }],
        tool_choice:{ type:"function", function:{ name:"interpret_order" } },
      })
    });
    if (!response.ok) { usage.status = `http_${response.status}`; return undefined; }
    const data = await response.json();
    const input = Number(data.usage?.prompt_tokens ?? 0), output = Number(data.usage?.completion_tokens ?? 0);
    usage.inputTokens += input; usage.outputTokens += output;
    const inRate = process.env.MODEL_INPUT_USD_PER_MILLION, outRate = process.env.MODEL_OUTPUT_USD_PER_MILLION;
    if (inRate !== undefined && outRate !== undefined && data.usage)
      usage.costUsd = (input*Number(inRate)+output*Number(outRate))/1000000;
    const raw = data.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
    const result = schema.parse(JSON.parse(raw));
    usage.status = "ok";
    return { ...result, term:result.term ?? undefined, cuisine:result.cuisine ?? undefined };
  } catch { usage.status = "response_or_network_error"; return undefined; }
}
