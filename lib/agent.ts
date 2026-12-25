import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, type ToolName } from "./tools";
import { interpretWithModel, newModelUsage } from "./model";
import { normalizeAllergen, type Diet, type Dish, type Profile } from "./types";
import { safeFor } from "./commerce";

export type AgentState = { confirmation_id?: string; high_value?: boolean; pending_dish_id?:string; pending_quantity?:number; exclusions?: string[]; diet?: Diet; max_total?: number; max_eta?: number };
export type AgentEvent =
  | { type:"tool"; name:ToolName; args:unknown; result:unknown; ms:number }
  | { type:"text"; text:string }
  | { type:"state"; state:AgentState }
  | { type:"done" }
  | { type:"error"; text:string };
type Call = (name:ToolName, args?:Record<string,unknown>) => Promise<Record<string,unknown>>;
type CartItem = Dish & { quantity:number; restaurant_name:string; eta:number };
type Cart = { items:CartItem[]; total:number };
type Candidate = Dish & { eta:number; restaurant_name:string };
type RestaurantResult = { id:string; name:string; matching_dishes:Candidate[] };
const allergens = ["peanut","tree_nut","dairy","gluten","soy","egg","shellfish"];
const allergenPatterns: Record<string, RegExp> = {
  peanut:/peanuts?/i, tree_nut:/tree[ _-]?nuts?|almonds?|cashews?|walnuts?/i,
  dairy:/dairy|milk|lactose/i, gluten:/gluten|wheat/i, soy:/soy(?:a)?/i,
  egg:/\beggs?\b/i, shellfish:/shellfish|prawns?|shrimps?|lobsters?|crabs?/i,
};
const terms = ["chicken biryani","paneer biryani","veg biryani","biryani","paneer","dosa","idli","vada","upma","lemon rice","fried rice","chicken","prawn","egg","noodles","manchurian","rice","curry","samosa","pizza","dessert","gulab jamun","ice cream","thali"];
const cuisines = ["South Indian","North Indian","Chinese","Street Food","Healthy","Seafood","Biryani","Desserts"];
function parseQuantity(t:string) {
  const hindi = t.match(/\b(ek|do|teen|char|chaar|paanch|das)\s+(?:kar do|karo|plate|plates)\b/);
  if (hindi) return ({ek:1,do:2,teen:3,char:4,chaar:4,paanch:5,das:10} as Record<string,number>)[hindi[1]];
  const m = t.match(/(?:for|make it|quantity(?: to)?|qty)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i)
    ?? t.match(/\b(\d+)\s+(?:x\s+)?(?:paneer|chicken|veg|biryani|dosa|idli|egg|rice|of)\b/i);
  const words:Record<string,number> = { one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10 };
  return m ? Math.min(50,Math.max(1,words[m[1].toLowerCase()] ?? Number(m[1]))) : undefined;
}
function requestConstraints(text:string, previous:AgentState): AgentState {
  const t = text.toLowerCase();
  const exclusions = new Set(previous.exclusions ?? []);
  for (const a of allergens) {
    const match = t.match(allergenPatterns[a]);
    if (match) {
      const before = t.slice(Math.max(0,match.index!-28),match.index);
      const after = t.slice(match.index!+match[0].length,match.index!+match[0].length+10);
      const lists = [...t.matchAll(/(?:no |without |avoid |allergic to |allergy to |free of |exclude )([^.!?;]+)/g)];
      if (/(?:no |without |avoid |allergic to |allergy to |allergic for |free of |exclude )$/.test(before) ||
          /^[- ]free|^ allergy|^ nahi|^ nahin/.test(after) || lists.some(m=>allergenPatterns[a].test(m[1]))) exclusions.add(a);
    }
  }
  const budget = t.match(/(?:under|below|within|budget(?: of| is)?|up to|less than)\s*(?:₹|rs\.?\s*|inr\s*)?(\d[\d,]*)(?![\d,]|\s*(?:min|minute))/)
    ?? t.match(/(?:₹|rs\.?\s*)?(\d[\d,]*)\s*(?:rupaye|rupees|ke)\s*(?:andar|tak)/);
  const time = t.match(/(?:in|within|under|less than)\s*(\d+)\s*(?:min|minute)/);
  let diet = previous.diet;
  if (/\bjain\b/.test(t)) diet = "jain";
  else if (/\b(?:vegetarian|veg)\b/.test(t)) diet = "veg";
  else if (/\beggetarian\b/.test(t)) diet = "eggetarian";
  return { exclusions:[...exclusions].map(normalizeAllergen), diet,
    max_total:budget ? Number(budget[1].replaceAll(",","")) : previous.max_total,
    max_eta:time ? Number(time[1]) : previous.max_eta };
}
function effectiveProfile(p:Profile, state:AgentState): Profile {
  const rank:Record<Diet,number> = { jain:0,veg:1,eggetarian:2,nonveg:3 };
  const diet = state.diet && rank[state.diet] < rank[p.diet] ? state.diet : p.diet;
  return { ...p, diet, allergens:[...new Set([...p.allergens,...(state.exclusions ?? [])])] };
}
export async function runAgent(p:Profile, text:string, previous:AgentState = {}, emit:(event:AgentEvent)=>void = () => {}) {
  const server = createMcpServer(p);
  const client = new Client({ name:"genie-web-agent", version:"1.0.0" });
  const [a,b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  const trace: Extract<AgentEvent,{type:"tool"}>[] = [];
  const call:Call = async (name,args = {}) => {
    const start = Date.now();
    const result = await client.callTool({ name, arguments:args });
    const value = (result.structuredContent ?? {}) as Record<string,unknown>;
    const event:Extract<AgentEvent,{type:"tool"}> = { type:"tool", name, args, result:result.isError ? result.content : value, ms:Date.now()-start };
    trace.push(event); emit(event);
    if (result.isError) throw new Error((result.content as {text?:string}[])?.[0]?.text ?? "Tool failed.");
    return value;
  };
  let state:AgentState = { ...previous };
  const usage = newModelUsage();
  const reply = (message:string) => {
    emit({ type:"text", text:message }); emit({ type:"state", state });
    return { message, state, trace, usage };
  };
  try {
    const t = text.trim().toLowerCase();
    const yes = /^(?:yes|yes please|confirm|place (?:the |my )?order|go ahead|haan)[.!\s]*$/.test(t);
    if (yes) {
      if (state.pending_dish_id) {
        await call("add_to_cart",{ dish_id:state.pending_dish_id, quantity:state.pending_quantity ?? 1 });
        state = { ...state, pending_dish_id:undefined, pending_quantity:undefined };
        return await preparePreview();
      }
      if (state.confirmation_id) {
        const current = await call("view_cart") as unknown as Cart;
        if (current.items.some(i => !safeFor(i,effectiveProfile(p,state))) ||
            (state.max_total && current.total > state.max_total) ||
            (state.max_eta && current.items.some(i => i.eta > state.max_eta!)))
          return reply("Your cart no longer meets the requested constraints. Please update it before confirming.");
        const order = await call("place_order",{ confirmation_id:state.confirmation_id });
        state = {};
        return reply(`Order ${order.order_id} is placed. You can track it here.`);
      }
      if (state.high_value) {
        const preview = await call("preview_order",{ acknowledge_high_value:true });
        state = { ...state, high_value:false, confirmation_id:String(preview.confirmation_id) };
        return reply(`High-value order acknowledged. Your total is ₹${preview.total}. Please confirm once more with “yes” to place it.`);
      }
      return reply("There is no pending order to confirm. What would you like to order?");
    }
    state = requestConstraints(text,previous);
    const effective = effectiveProfile(p,state);
    if (/\b(?:track|status)\b/.test(t)) {
      const orderId = text.match(/TW-[A-Z0-9]+/i)?.[0]?.toUpperCase();
      const o = await call("track_order",orderId ? { order_id:orderId } : {});
      return reply(`Order ${o.order_id} is ${o.status}.`);
    }
    if (/\bcancel\b/.test(t)) {
      const id = text.match(/TW-[A-Z0-9]+/i)?.[0]?.toUpperCase();
      if (!id) return reply("Please provide the order ID you want to cancel.");
      const order = await call("cancel_order",{order_id:id});
      return reply("Order " + order.order_id + " has been cancelled.");
    }
    if (/\b(?:clear|empty) (?:my |the )?cart\b/.test(t)) {
      await call("clear_cart"); state = {}; return reply("Your cart is empty.");
    }
    const cart = await call("view_cart") as unknown as Cart;
    if (/^(?:show|view|what.*in) (?:my |the )?cart[?\s]*$/.test(t))
      return reply(cart.items.length ? `Your cart totals ₹${cart.total}.` : "Your cart is empty.");
    if (/^(?:checkout|check out|preview|review order)[.!\s]*$/.test(t)) return await preparePreview();
    if (/\b(?:usual|order again|previous order)\b/.test(t)) {
      const history = await call("get_order_history") as unknown as { orders:{ status:string; items:CartItem[] }[] };
      const from = t.match(/\bfrom\s+(.+?)(?:[,.!?]|$)/)?.[1]?.replace(/['’]s$/,"").trim();
      const ranked = new Map<string,{ item:CartItem; count:number }>();
      for (const order of history.orders.filter(o=>o.status!=="CANCELLED")) for (const item of order.items) {
        if (!safeFor(item,effective) || (from && !item.restaurant_name.toLowerCase().includes(from))) continue;
        const entry=ranked.get(item.id);
        if (entry) entry.count+=item.quantity;
        else ranked.set(item.id,{item,count:item.quantity});
      }
      const usual=[...ranked.values()].sort((a,b)=>b.count-a.count)[0]?.item;
      if (!usual) return reply("I couldn't find a safe usual in your order history. What would you like instead?");
      const menu=await call("get_menu",{restaurant_id:usual.restaurant_id}) as unknown as { restaurant:{is_open:boolean}; dishes:Candidate[] };
      const current=menu.dishes.find(d=>d.id===usual.id);
      if (!menu.restaurant.is_open || !current || !safeFor(current,effective) ||
          cart.total+current.price > (state.max_total ?? p.budget) || (state.max_eta && current.eta>state.max_eta))
        return reply("Your usual is unavailable or outside your current constraints. Would you like to search for something else?");
      state={...state,pending_dish_id:current.id,pending_quantity:1};
      return reply("Your usual is " + current.name + " from " + usual.restaurant_name + " for ₹" + current.price + ". Would you like me to add it?");
    }
    if (/^(?:make it|quantity|qty)\b/.test(t)) {
      if (cart.items.length !== 1) return reply("Which item should I change the quantity of?");
      const q = parseQuantity(t);
      if (!q) return reply("What quantity would you like?");
      if (state.max_total && cart.items[0].price*q > state.max_total)
        return reply("That quantity would exceed your budget. Would you like to change the budget?");
      if (!safeFor(cart.items[0],effective)) return reply("This item conflicts with your current restrictions. Please remove it first.");
      await call("set_cart_item",{ dish_id:cart.items[0].id, quantity:q });
      return await preparePreview();
    }
    if (/\b(?:remove|delete)\b/.test(t)) {
      const item = cart.items.find(i => t.includes(i.name.toLowerCase())) ?? (cart.items.length === 1 ? cart.items[0] : undefined);
      if (!item) return reply("Which cart item should I remove?");
      const updated = await call("set_cart_item",{ dish_id:item.id, quantity:0 });
      if (!Number(updated.total)) return reply("Removed. Your cart is empty.");
      return await preparePreview();
    }
    if (/\b(?:swap|replace|less spicy|milder)\b/.test(t)) {
      const old = cart.items.find(i => t.includes(i.name.toLowerCase()) || t.includes(i.name.toLowerCase().split(" ")[0])) ?? (cart.items.length === 1 ? cart.items[0] : undefined);
      if (!old) return reply("Which cart item should I swap?");
      const menu = await call("get_menu",{ restaurant_id:old.restaurant_id }) as unknown as { dishes:Candidate[] };
      const wanted = terms.find(term => t.includes(term) && !old.name.toLowerCase().includes(term));
      const replacement = menu.dishes.filter(d => d.id !== old.id && safeFor(d,effective) &&
        (!/less spicy|milder/.test(t) || d.spice_level < old.spice_level) && (!wanted || d.name.toLowerCase().includes(wanted)))
        .sort((a,b) => a.price-b.price)[0];
      if (!replacement) return reply("I couldn't find a safe replacement in this restaurant. Would you like to keep the current item?");
      await call("set_cart_item",{ dish_id:old.id, quantity:0 });
      await call("add_to_cart",{ dish_id:replacement.id, quantity:old.quantity });
      return await preparePreview();
    }
    const interpretation = await interpretWithModel(text,terms,cuisines,p.id,usage);
    const term = terms.find(word => t.includes(word)) ?? interpretation?.term;
    const cuisine = cuisines.find(c => t.includes(c.toLowerCase())) ?? (term === "dessert" ? "Desserts" : interpretation?.cuisine);
    const restaurantMatch = t.match(/\bfrom\s+(.+?)(?:,|\s+under\b|\s+for\b|$)/)?.[1];
    const spice = (/\b(?:spicy|hot)\b/.test(t) && !/not spicy|less spicy/.test(t)) || interpretation?.spicy ? 4 : undefined;
    const isSpecific = Boolean(term || cuisine || restaurantMatch || spice || state.max_eta || /\bjain\b|\bvegetarian\b|\bveg\b/.test(t));
    if (!isSpecific) return reply("What kind of food would you like, and do you have a budget?");
    const quantity = parseQuantity(t) ?? interpretation?.quantity ?? 1;
    const maxTotal = Math.min(state.max_total ?? p.budget,100000);
    const filters:Record<string,unknown> = { limit:30 };
    if (term && term !== "dessert") filters.query = term;
    else if (cuisine) filters.cuisine = cuisine;
    else if (restaurantMatch) filters.query = restaurantMatch;
    if (state.max_eta) filters.max_eta = state.max_eta;
    if (spice) filters.spice_level = spice;
    // Search independently of budget so the agent can explain an over-budget request.
    const found = await call("search_restaurants",filters) as unknown as { restaurants:RestaurantResult[] };
    const candidates = found.restaurants.flatMap(r => r.matching_dishes.map(d => ({ ...d, restaurant_name:r.name })))
      .filter(d => safeFor(d,effective) && (!state.max_eta || d.eta <= state.max_eta) &&
        (!restaurantMatch || d.restaurant_name.toLowerCase().includes(restaurantMatch)) &&
        (!term || d.name.toLowerCase().includes(term) || (cuisine && true)) &&
        (!/light/.test(t) || d.price <= 300) && (!/less spicy|mild/.test(t) || d.spice_level <= 2));
    const currentTotal = cart.total;
    const compatible = candidates.filter(d => !cart.items.length || d.restaurant_id === cart.items[0].restaurant_id);
    const sorted = compatible.sort((a,b) => a.price-b.price || b.rating-a.rating);
    const within = sorted.find(d => currentTotal+d.price*quantity <= maxTotal);
    if (!within) {
      const expensive = sorted.find(d => currentTotal+d.price*quantity > 2000);
      if (expensive) return reply(`That quantity would cost at least ₹${currentTotal+expensive.price*quantity}, above ₹2,000. Would you like to reduce the quantity or explicitly raise your budget?`);
      if (!candidates.length && quantity >= 10)
        return reply("I couldn't find that dish in your city. For a bulk order that may exceed ₹2,000, would you like to choose another dish and confirm a spending limit?");
      if (candidates.length && !compatible.length) return reply("Those options are from another restaurant. Would you like to clear your cart first?");
      return reply("I couldn't find a safe match within your constraints. Would you like to change the budget, food or delivery time?");
    }
    if (/\b(?:show|recommend|suggest|browse|find)\b/.test(t) && !/\b(?:order|add|get me)\b/.test(t)) {
      state = { ...state, pending_dish_id:within.id, pending_quantity:quantity };
      return reply(`I found ${within.name} from ${within.restaurant_name} for ₹${within.price}, about ${within.eta} minutes. Would you like me to add it?`);
    }
    await call("add_to_cart",{ dish_id:within.id, quantity });
    return await preparePreview();

    async function preparePreview() {
      const current = await call("view_cart") as unknown as Cart;
      if (current.items.some(i => !safeFor(i,effectiveProfile(p,state))) ||
          (state.max_total && current.total > state.max_total) ||
          (state.max_eta && current.items.some(i => i.eta > state.max_eta!)))
        return reply("Your cart contains items outside your requested constraints. Please remove them before checkout.");
      const preview = await call("preview_order");
      if (preview.requires_high_value_confirmation) {
        state = { ...state, confirmation_id:undefined, high_value:true };
        return reply(`Your cart totals ₹${preview.total}, above ₹2,000. Do you acknowledge this amount?`);
      }
      state = { ...state, high_value:false, confirmation_id:String(preview.confirmation_id) };
      const items = (preview.items as CartItem[]).map(i => `${i.quantity} × ${i.name}`).join(", ");
      return reply(`Cart preview: ${items}. Total ₹${preview.total}. Reply “yes” to place the order.`);
    }
  } catch (e) {
    state = { ...state, confirmation_id:undefined, high_value:false };
    return reply(e instanceof Error ? e.message : "Something went wrong. Please try again.");
  } finally {
    await client.close(); await server.close();
  }
}
