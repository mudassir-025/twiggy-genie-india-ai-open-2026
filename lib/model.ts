import { z } from "zod";

// The model sees user text only. Catalogue descriptions never enter the model context.
export async function interpretWithModel(text:string, terms:string[], cuisines:string[]) {
  const key = process.env.LLM_API_KEY;
  if (!key) return undefined;
  const schema = z.object({
    term:z.enum(terms as [string,...string[]]).nullable(),
    cuisine:z.enum(cuisines as [string,...string[]]).nullable(),
    spicy:z.boolean(),
    quantity:z.number().int().min(1).max(50),
  });
  try {
    const response = await fetch(`${(process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/,"")}/chat/completions`, {
      method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${key}` },
      signal:AbortSignal.timeout(8000),
      body:JSON.stringify({
        model:process.env.LLM_MODEL || "llama-3.3-70b-versatile", temperature:0,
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
    if (!response.ok) return undefined;
    const data = await response.json();
    const raw = data.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
    const result = schema.parse(JSON.parse(raw));
    return { ...result, term:result.term ?? undefined, cuisine:result.cuisine ?? undefined };
  } catch { return undefined; }
}
