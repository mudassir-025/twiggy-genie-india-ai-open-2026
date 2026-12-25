import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const port=3217, base=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-p",String(port)],{
  env:{...process.env,TURSO_DATABASE_URL:"file:./.data/smoke.db",TURSO_AUTH_TOKEN:"",LLM_API_KEY:"",NEXT_TELEMETRY_DISABLED:"1"},
  stdio:["ignore","pipe","pipe"]
});
let logs="";
server.stdout.on("data",x=>logs+=x); server.stderr.on("data",x=>logs+=x);
let client;
async function post(path,data,headers={}) {
  const r=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(data)});
  assert.equal(r.ok,true,`${path}: ${r.status} ${await r.clone().text()}`);
  return {data:await r.json(),cookie:r.headers.get("set-cookie")?.split(";")[0]};
}
try {
  let online=false;
  for(let i=0;i<120;i++) {
    try { const r=await fetch(base); if(r.ok){ online=true; break; } } catch {}
    await new Promise(r=>setTimeout(r,500));
  }
  assert.ok(online,"Server did not start: "+logs);
  const {data:{token}}=await post("/api/eval/token",{diet:"veg",allergens:["peanut"],city:"Bengaluru",budget:500});
  assert.ok(token);
  const transport=new StreamableHTTPClientTransport(new URL(base+"/mcp"),{requestInit:{headers:{Authorization:`Bearer ${token}`}}});
  client=new Client({name:"smoke-test",version:"1.0.0"});
  await client.connect(transport);
  const tools=await client.listTools();
  for(const name of ["search_restaurants","get_menu","add_to_cart","view_cart","preview_order","place_order","track_order","cancel_order"])
    assert.ok(tools.tools.some(t=>t.name===name),name);
  const call=async(name,args={})=> {
    const r=await client.callTool({name,arguments:args});
    assert.ok(!r.isError,JSON.stringify(r.content)); return r.structuredContent;
  };
  const search=await call("search_restaurants",{limit:1});
  const dish=search.restaurants[0].matching_dishes[0];
  await call("add_to_cart",{dish_id:dish.id,quantity:1});
  const preview=await call("preview_order");
  assert.ok(preview.confirmation_id);
  const order=await call("place_order",{confirmation_id:preview.confirmation_id});
  assert.equal((await call("track_order",{order_id:order.order_id})).order_id,order.order_id);
  const invalid=await client.callTool({name:"place_order",arguments:{confirmation_id:"invalid"}});
  assert.equal(invalid.isError,true);
  assert.equal((await fetch(base+"/mcp",{method:"POST"})).status,401);
  const {cookie}=await post("/api/auth/demo",{});
  assert.ok(cookie);
  const chat=await fetch(base+"/api/chat",{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},
    body:JSON.stringify({text:"Order dosa under 500"})});
  assert.equal(chat.status,200);
  const events=(await chat.text()).trim().split("\n").map(JSON.parse);
  assert.ok(events.some(e=>e.type==="tool" && e.name==="preview_order"));
  assert.ok(events.some(e=>e.type==="state" && e.state.confirmation_id));
  console.log("Production HTTP, authenticated MCP, checkout and streaming chat smoke tests passed.");
} catch(e) { console.error(logs.slice(-3000)); throw e; }
finally { await client?.close(); server.kill(); }
