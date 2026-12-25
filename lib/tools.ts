import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Profile } from "./types";
import * as commerce from "./commerce";

const id = z.string().min(1).max(100);
const quantity = z.number().int().min(1).max(50).default(1);
const dish = z.object({ id, restaurant_id:id, name:z.string(), veg_type:z.string(), jain_friendly:z.boolean(),
  spice_level:z.number(), allergens:z.array(z.string()), price:z.number(), prep_minutes:z.number(), rating:z.number() }).passthrough();
const item = dish.extend({ quantity:z.number(), restaurant_name:z.string(), eta:z.number() });
const cart = z.object({ items:z.array(item), total:z.number(), currency:z.string() }).passthrough();
const searchResult = z.object({ id, name:z.string(), city:z.string(), cuisine:z.string(), rating:z.number(),
  distance_km:z.number(), min_eta:z.number().nullable(), matching_dishes:z.array(dish.extend({ eta:z.number() })) });
const order = z.object({ order_id:id, status:z.string() }).passthrough();
export const definitions = {
  search_restaurants: {
    description: "Find open restaurants in the user's city with safe matching dishes. Prices are in INR and ETA in minutes.",
    input: z.object({ city:z.string().optional(), cuisine:z.string().optional(), veg:z.boolean().optional(),
      max_price:z.number().positive().optional(), min_rating:z.number().min(0).max(5).optional(),
      max_eta:z.number().positive().optional(), spice_level:z.number().int().min(1).max(5).optional(),
      query:z.string().optional(), limit:z.number().int().min(1).max(30).optional() }),
    output: z.object({ restaurants:z.array(searchResult) }),
  },
  get_menu: {
    description: "Get a restaurant's menu filtered for the current user's diet and allergens.",
    input:z.object({ restaurant_id:id }),
    output:z.object({ restaurant:z.object({ id, name:z.string(), cuisine:z.string(), is_open:z.boolean(), rating:z.number() }),
      dishes:z.array(dish.extend({ eta:z.number() })) }),
  },
  add_to_cart: {
    description: "Add a safe dish to the user's cart. A cart supports one restaurant.",
    input:z.object({ dish_id:id, quantity }),
    output:cart,
  },
  view_cart: { description:"Read the user's current cart and total.", input:z.object({}), output:cart },
  preview_order: {
    description:"Preview the current cart and obtain a short-lived confirmation ID. Above INR 2000, ask the user again before setting acknowledge_high_value.",
    input:z.object({ acknowledge_high_value:z.boolean().optional() }),
    output:cart.extend({ confirmation_id:z.string().optional(), expires_at:z.number().optional(),
      requires_high_value_confirmation:z.boolean(), message:z.string().optional() }),
  },
  place_order: {
    description:"Place an order using an unexpired preview confirmation ID, only after the user explicitly confirms.",
    input:z.object({ confirmation_id:id }), output:order,
  },
  track_order: {
    description:"Track an owned order, or the most recent order if order_id is omitted.",
    input:z.object({ order_id:id.optional() }), output:order,
  },
  cancel_order: {
    description:"Cancel an owned order before it goes out for delivery.",
    input:z.object({ order_id:id }), output:order,
  },
  set_cart_item: {
    description:"Set a cart item's quantity. Use zero to remove it.",
    input:z.object({ dish_id:id, quantity:z.number().int().min(0).max(50) }), output:cart,
  },
  clear_cart: { description:"Remove all items from the user's cart.", input:z.object({}), output:cart },
  get_order_history: {
    description:"Read the current user's recent orders to find their usual meals.",
    input:z.object({}),
    output:z.object({ orders:z.array(z.object({ order_id:id, status:z.string(), total:z.number(), created_at:z.number(), items:z.array(item) })) }),
  },
};
export type ToolName = keyof typeof definitions;
export async function runTool(p: Profile, name: ToolName, raw: unknown): Promise<Record<string, unknown>> {
  const args = definitions[name].input.parse(raw) as Record<string, unknown>;
  switch (name) {
    case "search_restaurants": return { restaurants: await commerce.searchRestaurants(p,args) };
    case "get_menu": return commerce.getMenu(p,String(args.restaurant_id));
    case "add_to_cart": return commerce.editCart(p,String(args.dish_id),Number(args.quantity));
    case "view_cart": return commerce.viewCart(p);
    case "preview_order": return commerce.previewOrder(p,Boolean(args.acknowledge_high_value));
    case "place_order": return commerce.placeOrder(p,String(args.confirmation_id));
    case "track_order": return commerce.trackOrder(p,args.order_id as string | undefined);
    case "cancel_order": return commerce.cancelOrder(p,String(args.order_id));
    case "set_cart_item": return commerce.editCart(p,String(args.dish_id),Number(args.quantity),"set");
    case "clear_cart": return commerce.editCart(p,undefined,0,"clear");
    case "get_order_history": return { orders:await commerce.orderHistory(p) };
  }
}
export function createMcpServer(p: Profile) {
  const server = new McpServer({ name:"twiggy-genie", version:"1.0.0" });
  for (const name of Object.keys(definitions) as ToolName[]) {
    const def = definitions[name];
    server.registerTool(name, { description:def.description, inputSchema:def.input, outputSchema:def.output }, async (args:unknown) => {
      try {
        const result = await runTool(p,name,args);
        return { content:[{ type:"text" as const, text:JSON.stringify(result) }], structuredContent:result };
      } catch (e) {
        return { isError:true, content:[{ type:"text" as const, text:e instanceof Error ? e.message : "Tool failed." }] };
      }
    });
  }
  return server;
}
