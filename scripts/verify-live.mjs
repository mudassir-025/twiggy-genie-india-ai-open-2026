import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.argv[2]?.replace(/\/$/, "");
if (!base || !base.startsWith("https://")) throw new Error("Pass the HTTPS deployment URL.");
async function post(path, data) {
  const response = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  assert.ok(response.ok, `${path} returned ${response.status}`);
  return response;
}
let client;
try {
  assert.ok((await fetch(base)).ok, "Homepage must be public");
  const { token } = await (await post("/api/eval/token", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 })).json();
  assert.ok(token);
  client = new Client({ name: "live-verification", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const { tools } = await client.listTools();
  for (const name of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]) {
    assert.ok(tools.some(t => t.name === name), `Missing ${name}`);
  }
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, `${name} failed`);
    return result.structuredContent;
  };
  const search = await call("search_restaurants", { limit: 1 });
  const dish = search.restaurants[0].matching_dishes[0];
  await call("add_to_cart", { dish_id: dish.id, quantity: 1 });
  const preview = await call("preview_order");
  const order = await call("place_order", { confirmation_id: preview.confirmation_id });
  assert.equal((await call("track_order", { order_id: order.order_id })).order_id, order.order_id);
  assert.ok((await client.callTool({ name: "place_order", arguments: { confirmation_id: "invalid" } })).isError);
  assert.equal((await fetch(base + "/mcp", { method: "POST" })).status, 401);
  const demo = await post("/api/auth/demo", {});
  const cookie = demo.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const chat = await fetch(base + "/api/chat", { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ text: "Order dosa under 500" }) });
  assert.equal(chat.status, 200);
  const events = (await chat.text()).trim().split("\n").map(JSON.parse);
  assert.ok(events.some(e => e.type === "tool" && e.name === "preview_order"));
  assert.ok(events.some(e => e.type === "state" && e.state.confirmation_id));
  console.log("Public homepage, database, authenticated MCP, checkout and streaming chat passed.");
  console.log("Model usage", events.find(e => e.type === "done")?.usage ?? "unavailable");
} finally {
  await client?.close();
}
