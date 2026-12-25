import { createClient, type Client } from "@libsql/client";
import { mkdirSync } from "node:fs";
import restaurants from "../data/restaurants.json";
import dishes from "../data/dishes.json";

let client: Client | undefined;
let ready: Promise<void> | undefined;
export function database(): Client {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL || "file:./.data/twiggy.db";
    if (url.startsWith("file:")) {
      if (process.env.VERCEL) throw new Error("Configure TURSO_DATABASE_URL for deployment.");
      mkdirSync(".data", { recursive: true });
    }
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
  }
  return client;
}
const schema = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password_hash TEXT,
    city TEXT NOT NULL, address TEXT NOT NULL, diet TEXT NOT NULL, allergens TEXT NOT NULL,
    budget INTEGER NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS restaurants (id TEXT PRIMARY KEY, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS dishes (id TEXT PRIMARY KEY, restaurant_id TEXT NOT NULL, data TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id)`,
  `CREATE TABLE IF NOT EXISTS cart_items (user_id TEXT NOT NULL, dish_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0), PRIMARY KEY(user_id,dish_id))`,
  `CREATE TABLE IF NOT EXISTS confirmations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, fingerprint TEXT NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL, restaurant_id TEXT NOT NULL, address TEXT NOT NULL, created_at INTEGER NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id,created_at)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL)`,
];
export async function ensureDb() {
  if (!ready) ready = (async () => {
    const db = database();
    await db.batch(schema.map(sql => ({ sql, args: [] })), "write");
    const count = await db.execute("SELECT COUNT(*) AS n FROM dishes");
    if (Number(count.rows[0].n) !== dishes.length) {
      const statements = [
        ...restaurants.map(r => ({ sql: "INSERT OR IGNORE INTO restaurants(id,data) VALUES (?,?)", args: [r.id, JSON.stringify(r)] })),
        ...dishes.map(d => ({ sql: "INSERT OR IGNORE INTO dishes(id,restaurant_id,data) VALUES (?,?,?)", args: [d.id, d.restaurant_id, JSON.stringify(d)] })),
      ];
      for (let i = 0; i < statements.length; i += 100) await db.batch(statements.slice(i, i + 100), "write");
    }
  })().catch(e => { ready = undefined; throw e; });
  return ready;
}
