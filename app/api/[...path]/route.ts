import { z } from "zod";
import * as commerce from "@/lib/commerce";
import { body, checkOrigin, clearSession, currentUser, errorResponse, getToken, sessionResponse } from "@/lib/http";
import { definitions, runTool, type ToolName } from "@/lib/tools";
import { AppError } from "@/lib/types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const profileSchema = z.object({
  city:z.string().min(1).max(80), diet:z.enum(["veg","jain","eggetarian","nonveg"]),
  allergens:z.array(z.string().min(1).max(60)).max(30).default([]), budget:z.number().int().positive().max(100000).default(500),
  address:z.string().max(300).optional(), lat:z.number().optional(), lng:z.number().optional(),
});
const registerSchema = profileSchema.extend({ email:z.string().email().max(254), password:z.string().min(8).max(128), name:z.string().max(80).optional() });
type Context = { params:Promise<{ path:string[] }> };
async function handle(request:Request, context:Context) {
  try {
    const path = (await context.params).path.join("/");
    const method = request.method;
    if (method !== "GET") checkOrigin(request);
    if (path === "eval/token" && method === "POST") {
      const result = await commerce.createUser(profileSchema.parse(await body(request)),true);
      return Response.json({ token:result.token }, { headers:{ "Cache-Control":"no-store" } });
    }
    if (path === "auth/demo" && method === "POST") {
      const result = await commerce.createUser({ city:"Bengaluru", diet:"veg", allergens:[], budget:500, name:"Guest" },true);
      return sessionResponse({ profile:result.profile },result.token,request);
    }
    if (path === "auth/signup" && method === "POST") {
      const result = await commerce.createUser(registerSchema.parse(await body(request)));
      return sessionResponse({ profile:result.profile },result.token,request);
    }
    if (path === "auth/login" && method === "POST") {
      const input = z.object({ email:z.string(), password:z.string() }).parse(await body(request));
      const result = await commerce.login(input.email,input.password);
      return sessionResponse({ profile:result.profile },result.token,request);
    }
    if (path === "auth/logout" && method === "POST") {
      const token = getToken(request);
      if (token) await commerce.logout(token);
      return clearSession();
    }
    const user = await currentUser(request);
    if (path === "profile" && method === "GET") return Response.json({ profile:user });
    if (path === "profile" && method === "PATCH") return Response.json({ profile:await commerce.updateProfile(user,profileSchema.parse(await body(request))) });
    if (path === "auth/connection-token" && method === "POST") return Response.json({ token:getToken(request) }, { headers:{ "Cache-Control":"no-store" } });
    if (path === "orders" && method === "GET") return Response.json({ orders:await commerce.orderHistory(user) });
    if (path === "restaurants" && method === "GET") {
      const params = Object.fromEntries(new URL(request.url).searchParams);
      const filters = definitions.search_restaurants.input.parse({
        ...params, ...(params.max_price ? { max_price:Number(params.max_price) } : {}),
        ...(params.max_eta ? { max_eta:Number(params.max_eta) } : {}), ...(params.min_rating ? { min_rating:Number(params.min_rating) } : {}),
        ...(params.spice_level ? { spice_level:Number(params.spice_level) } : {}), ...(params.limit ? { limit:Number(params.limit) } : {}),
        ...(params.veg ? { veg:params.veg === "true" } : {})
      });
      return Response.json(await runTool(user,"search_restaurants",filters));
    }
    if (path.startsWith("menus/") && method === "GET") return Response.json(await runTool(user,"get_menu",{ restaurant_id:path.slice(6) }));
    if (path === "cart" && method === "GET") return Response.json(await commerce.viewCart(user));
    if (path === "cart" && method === "POST") return Response.json(await runTool(user,"add_to_cart",await body(request)));
    if (path === "cart" && method === "PATCH") return Response.json(await runTool(user,"set_cart_item",await body(request)));
    if (path === "cart" && method === "DELETE") return Response.json(await runTool(user,"clear_cart",{}));
    if (path === "orders/preview" && method === "POST") return Response.json(await runTool(user,"preview_order",await body(request)));
    if (path === "orders" && method === "POST") return Response.json(await runTool(user,"place_order",await body(request)));
    if (path.startsWith("orders/") && method === "GET") return Response.json(await runTool(user,"track_order",{ order_id:path.slice(7) }));
    if (path.startsWith("orders/") && method === "DELETE") return Response.json(await runTool(user,"cancel_order",{ order_id:path.slice(7) }));
    if (path.startsWith("tools/") && method === "POST") {
      const name = path.slice(6);
      if (Object.hasOwn(definitions,name)) return Response.json(await runTool(user,name as ToolName,await body(request)));
    }
    throw new AppError("Endpoint not found.",404);
  } catch (e) { return errorResponse(e); }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
