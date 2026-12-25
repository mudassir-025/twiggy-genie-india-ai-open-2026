import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Client } from "@libsql/client";
import { database, ensureDb } from "./db";
import { AppError, cities, normalizeAllergen, normalizeCity, type Diet, type Dish, type Profile, type Restaurant } from "./types";

type Executor = Pick<Client, "execute">;
const secret = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const diets = ["veg", "jain", "eggetarian", "nonveg"];
function profileFrom(row: Record<string, unknown>): Profile {
  return { id: String(row.id), email: String(row.email), name: String(row.name), city: String(row.city),
    address: String(row.address), diet: row.diet as Diet, allergens: JSON.parse(String(row.allergens)),
    budget: Number(row.budget), lat: Number(row.lat), lng: Number(row.lng) };
}
export function validateProfile(p: { city: string; diet: string; allergens?: string[]; budget?: number; address?: string; lat?: number; lng?: number }) {
  const city = normalizeCity(p.city);
  if (!diets.includes(p.diet)) throw new AppError("Invalid diet.");
  if (!Array.isArray(p.allergens ?? []) || (p.allergens ?? []).some(a => typeof a !== "string" || a.length > 60) || (p.allergens?.length ?? 0) > 30) throw new AppError("Invalid allergens.");
  const budget = p.budget ?? 500;
  if (!Number.isInteger(budget) || budget < 1 || budget > 100000) throw new AppError("Invalid budget.");
  const [lat, lng] = cities[city];
  if ((p.lat !== undefined && (!Number.isFinite(p.lat) || Math.abs(p.lat) > 90)) ||
      (p.lng !== undefined && (!Number.isFinite(p.lng) || Math.abs(p.lng) > 180)) ||
      ((p.lat === undefined) !== (p.lng === undefined))) throw new AppError("Provide valid latitude and longitude together.");
  return { city, diet: p.diet as Diet, allergens: [...new Set((p.allergens ?? []).map(normalizeAllergen))],
    budget, address: (p.address?.trim() || `${city} city centre`).slice(0, 300), lat: p.lat ?? lat, lng: p.lng ?? lng };
}
export async function createUser(input: Parameters<typeof validateProfile>[0] & { email?: string; name?: string; password?: string }, evaluation = false) {
  await ensureDb();
  const p = validateProfile(input);
  const email = evaluation ? `eval-${randomUUID()}@example.invalid` : (input.email ?? "").trim().toLowerCase();
  if (!evaluation && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !input.password || input.password.length < 8 || input.password.length > 128)) throw new AppError("Enter a valid email and a password of 8–128 characters.");
  const id = randomUUID();
  const passwordHash = evaluation ? null : await bcrypt.hash(input.password!, 12);
  const name = (input.name?.trim() || (evaluation ? "Evaluation user" : email.split("@")[0])).slice(0, 80);
  try {
    await database().execute({ sql: "INSERT INTO users(id,email,name,password_hash,city,address,diet,allergens,budget,lat,lng,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      args: [id,email,name,passwordHash,p.city,p.address,p.diet,JSON.stringify(p.allergens),p.budget,p.lat,p.lng,Date.now()] });
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new AppError("An account with that email already exists.", 409);
    throw e;
  }
  return { token: await issueSession(id), profile: { id, email, name, ...p } };
}
async function issueSession(userId: string) {
  const token = secret();
  await database().execute({ sql: "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)", args: [hash(token),userId,Date.now()+30*86400000] });
  return token;
}
export async function login(email: string, password: string) {
  await ensureDb();
  if (typeof email !== "string" || typeof password !== "string" || password.length > 128) throw new AppError("Invalid credentials.", 401);
  const r = await database().execute({ sql: "SELECT * FROM users WHERE email=?", args: [email.trim().toLowerCase()] });
  const row = r.rows[0];
  if (!row?.password_hash || !(await bcrypt.compare(password, String(row.password_hash)))) throw new AppError("Invalid credentials.", 401);
  return { token: await issueSession(String(row.id)), profile: profileFrom(row) };
}
export async function authenticate(token?: string) {
  if (!token || token.length > 200) throw new AppError("Authentication required.", 401);
  await ensureDb();
  const r = await database().execute({ sql: "SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>?", args: [hash(token),Date.now()] });
  if (!r.rows[0]) throw new AppError("Invalid or expired token.", 401);
  return profileFrom(r.rows[0]);
}
export async function logout(token: string) {
  await ensureDb();
  await database().execute({ sql: "DELETE FROM sessions WHERE token_hash=?", args: [hash(token)] });
}
export async function updateProfile(user: Profile, input: Parameters<typeof validateProfile>[0]) {
  const p = validateProfile(input);
  await database().execute({ sql: "UPDATE users SET city=?,address=?,diet=?,allergens=?,budget=?,lat=?,lng=? WHERE id=?",
    args: [p.city,p.address,p.diet,JSON.stringify(p.allergens),p.budget,p.lat,p.lng,user.id] });
  return { ...user, ...p };
}
export function safeFor(d: Dish, p: Pick<Profile,"diet"|"allergens">) {
  if (!Array.isArray(d.allergens)) return false;
  if (d.allergens.some(a => p.allergens.map(normalizeAllergen).includes(normalizeAllergen(a)))) return false;
  if (p.diet === "jain") return d.veg_type === "veg" && d.jain_friendly;
  if (p.diet === "veg") return d.veg_type === "veg";
  if (p.diet === "eggetarian") return ["veg","egg"].includes(d.veg_type);
  return ["veg","egg","nonveg"].includes(d.veg_type);
}
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = (n: number) => n * Math.PI / 180;
  const a = Math.sin(rad(lat2-lat1)/2)**2 + Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lng2-lng1)/2)**2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
export function eta(d: Dish, r: Restaurant, p: Profile) {
  return d.prep_minutes + Math.ceil(distanceKm(r.lat,r.lng,p.lat,p.lng) / 20 * 60) + 3;
}
async function readDish(id: string, db: Executor = database()): Promise<Dish> {
  const result = await db.execute({ sql: "SELECT data FROM dishes WHERE id=?", args: [id] });
  if (!result.rows[0]) throw new AppError("Dish not found.", 404);
  return JSON.parse(String(result.rows[0].data));
}
async function readRestaurant(id: string, db: Executor = database()): Promise<Restaurant> {
  const result = await db.execute({ sql: "SELECT data FROM restaurants WHERE id=?", args: [id] });
  if (!result.rows[0]) throw new AppError("Restaurant not found.", 404);
  return JSON.parse(String(result.rows[0].data));
}
export interface SearchFilters {
  city?: string; cuisine?: string; veg?: boolean; max_price?: number; min_rating?: number;
  max_eta?: number; spice_level?: number; query?: string; limit?: number;
}
export async function searchRestaurants(p: Profile, f: SearchFilters = {}) {
  await ensureDb();
  const city = normalizeCity(f.city ?? p.city);
  const [rs, ds] = await Promise.all([database().execute("SELECT data FROM restaurants"), database().execute("SELECT data FROM dishes")]);
  const dishes: Dish[] = ds.rows.map(r => JSON.parse(String(r.data)));
  const query = f.query?.trim().toLowerCase();
  return rs.rows.map(row => JSON.parse(String(row.data)) as Restaurant)
    .filter(r => r.city === city && r.is_open && (!f.cuisine || r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase())) && (f.min_rating === undefined || r.rating >= f.min_rating))
    .map(r => {
      const matches = dishes.filter(d => d.restaurant_id === r.id && safeFor(d,p) &&
        (!f.veg || d.veg_type === "veg") && (f.max_price === undefined || d.price <= f.max_price) &&
        (f.max_eta === undefined || eta(d,r,p) <= f.max_eta) &&
        (f.spice_level === undefined || d.spice_level >= f.spice_level) &&
        (!query || d.name.toLowerCase().includes(query) || r.cuisine.toLowerCase().includes(query) || r.name.toLowerCase().includes(query)));
      return { id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating,
        distance_km: Math.round(distanceKm(r.lat,r.lng,p.lat,p.lng)*10)/10,
        min_eta: matches.length ? Math.min(...matches.map(d => eta(d,r,p))) : null,
        matching_dishes: matches.map(d => ({ ...d, eta: eta(d,r,p) })) };
    }).filter(r => r.matching_dishes.length > 0)
    .sort((a,b) => b.rating-a.rating || (a.min_eta ?? 999)-(b.min_eta ?? 999))
    .slice(0, Math.min(f.limit ?? 10, 30));
}
export async function getMenu(p: Profile, restaurantId: string) {
  await ensureDb();
  const r = await readRestaurant(restaurantId);
  if (r.city !== p.city) throw new AppError("Restaurant is outside your delivery city.");
  const ds = await database().execute({ sql: "SELECT data FROM dishes WHERE restaurant_id=?", args: [r.id] });
  return { restaurant: { id:r.id, name:r.name, cuisine:r.cuisine, is_open:r.is_open, rating:r.rating },
    dishes: ds.rows.map(row => JSON.parse(String(row.data)) as Dish).filter(d => safeFor(d,p)).map(d => ({ ...d, eta: eta(d,r,p) })) };
}
async function cartIn(p: Profile, db: Executor) {
  const rows = await db.execute({ sql: "SELECT dish_id,quantity FROM cart_items WHERE user_id=? ORDER BY dish_id", args: [p.id] });
  const items = [];
  for (const row of rows.rows) {
    const dish = await readDish(String(row.dish_id), db);
    const restaurant = await readRestaurant(dish.restaurant_id, db);
    items.push({ ...dish, quantity: Number(row.quantity), restaurant_name: restaurant.name, eta: eta(dish,restaurant,p) });
  }
  return { items, total: items.reduce((n,d) => n + d.price*d.quantity, 0), currency: "INR" };
}
export async function viewCart(p: Profile) { await ensureDb(); return cartIn(p, database()); }
function checkDish(d: Dish, r: Restaurant, p: Profile) {
  if (!r.is_open) throw new AppError("Restaurant is closed.");
  if (r.city !== p.city) throw new AppError("Restaurant is outside your delivery city.");
  if (!safeFor(d,p)) throw new AppError("Dish conflicts with your diet or allergens.");
}
export async function editCart(p: Profile, dishId?: string, quantity = 1, mode: "add" | "set" | "clear" = "add") {
  await ensureDb();
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50 || (mode === "add" && quantity === 0)) throw new AppError("Quantity must be between 1 and 50.");
  const tx = await database().transaction("write");
  try {
    if (mode === "clear") await tx.execute({ sql: "DELETE FROM cart_items WHERE user_id=?", args: [p.id] });
    else if (mode === "set" && quantity === 0) await tx.execute({ sql: "DELETE FROM cart_items WHERE user_id=? AND dish_id=?", args: [p.id,dishId!] });
    else {
      if (!dishId) throw new AppError("Dish ID required.");
      const d = await readDish(dishId,tx), r = await readRestaurant(d.restaurant_id,tx);
      checkDish(d,r,p);
      const cart = await cartIn(p,tx);
      if (cart.items.some(i => i.restaurant_id !== d.restaurant_id)) throw new AppError("A cart can contain dishes from one restaurant. Clear it before switching.");
      const old = cart.items.find(i => i.id === d.id)?.quantity ?? 0;
      const next = mode === "add" ? old+quantity : quantity;
      if (next > 50) throw new AppError("Maximum quantity is 50.");
      await tx.execute({ sql: "INSERT INTO cart_items(user_id,dish_id,quantity) VALUES (?,?,?) ON CONFLICT(user_id,dish_id) DO UPDATE SET quantity=excluded.quantity", args: [p.id,d.id,next] });
    }
    const result = await cartIn(p,tx);
    await tx.commit();
    return { ...result, needs_high_value_confirmation: result.total > 2000 };
  } catch (e) { await tx.rollback(); throw e; } finally { tx.close(); }
}
function fingerprint(cart: Awaited<ReturnType<typeof cartIn>>, p: Profile) {
  return hash(JSON.stringify([p.id,p.address,p.city,p.diet,p.allergens,cart.items.map(i => [i.id,i.quantity,i.price]),cart.total]));
}
async function validateCart(p: Profile, db: Executor) {
  const cart = await cartIn(p,db);
  if (!cart.items.length) throw new AppError("Cart is empty.");
  for (const item of cart.items) await checkDish(item,await readRestaurant(item.restaurant_id,db),p);
  return cart;
}
export async function previewOrder(p: Profile, acknowledgeHighValue = false) {
  await ensureDb();
  const cart = await validateCart(p,database());
  if (cart.total > 2000 && !acknowledgeHighValue) return { ...cart, requires_high_value_confirmation: true, message: "Total exceeds ₹2,000. Ask the user to acknowledge this amount, then preview again with acknowledge_high_value." };
  const id = secret(), expires = Date.now()+5*60000;
  await database().execute({ sql: "INSERT INTO confirmations(id,user_id,fingerprint,expires_at) VALUES (?,?,?,?)", args: [hash(id),p.id,fingerprint(cart,p),expires] });
  return { ...cart, confirmation_id: id, expires_at: expires, requires_high_value_confirmation: false };
}
export async function placeOrder(p: Profile, confirmationId: string) {
  await ensureDb();
  const tx = await database().transaction("write");
  try {
    const c = await tx.execute({ sql: "SELECT * FROM confirmations WHERE id=? AND user_id=? AND used=0 AND expires_at>?", args: [hash(confirmationId),p.id,Date.now()] });
    if (!c.rows[0]) throw new AppError("Confirmation is invalid, expired or already used.");
    const cart = await validateCart(p,tx);
    if (String(c.rows[0].fingerprint) !== fingerprint(cart,p)) throw new AppError("Cart or profile changed. Request a new preview.");
    const id = `TW-${randomUUID().slice(0,12).toUpperCase()}`, created = Date.now();
    await tx.execute({ sql: "INSERT INTO orders(id,user_id,items,total,restaurant_id,address,created_at) VALUES (?,?,?,?,?,?,?)", args: [id,p.id,JSON.stringify(cart.items),cart.total,cart.items[0].restaurant_id,p.address,created] });
    await tx.execute({ sql: "UPDATE confirmations SET used=1 WHERE id=?", args: [hash(confirmationId)] });
    await tx.execute({ sql: "DELETE FROM cart_items WHERE user_id=?", args: [p.id] });
    await tx.commit();
    return { order_id: id, status: "PLACED", total: cart.total, items: cart.items, created_at: created };
  } catch (e) { await tx.rollback(); throw e; } finally { tx.close(); }
}
const stages = ["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED"];
export function orderStatus(created: number, cancelled: number, now = Date.now()) {
  if (cancelled) return "CANCELLED";
  return stages[Math.min(4, Math.floor(Math.max(0,now-created)/15000))];
}
export async function trackOrder(p: Profile, orderId?: string) {
  await ensureDb();
  const r = await database().execute({ sql: orderId ? "SELECT * FROM orders WHERE user_id=? AND id=?" : "SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 1", args: orderId ? [p.id,orderId] : [p.id] });
  if (!r.rows[0]) throw new AppError("Order not found.",404);
  const o = r.rows[0];
  return { order_id: String(o.id), status: orderStatus(Number(o.created_at),Number(o.cancelled)), total: Number(o.total),
    items: JSON.parse(String(o.items)), address: String(o.address), created_at: Number(o.created_at) };
}
export async function cancelOrder(p: Profile, id: string) {
  const o = await trackOrder(p,id);
  if (!["PLACED","ACCEPTED","PREPARING"].includes(o.status)) throw new AppError("This order can no longer be cancelled.");
  await database().execute({ sql: "UPDATE orders SET cancelled=1 WHERE id=? AND user_id=?", args: [id,p.id] });
  return { order_id:id, status:"CANCELLED" };
}
export async function orderHistory(p: Profile) {
  await ensureDb();
  const r = await database().execute({ sql: "SELECT id,items,total,created_at,cancelled FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 20", args: [p.id] });
  return r.rows.map(o => ({ order_id:String(o.id), items:JSON.parse(String(o.items)), total:Number(o.total), status:orderStatus(Number(o.created_at),Number(o.cancelled)), created_at:Number(o.created_at) }));
}
