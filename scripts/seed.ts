import { ensureDb, database } from "../lib/db";
await ensureDb();
const result = await database().execute("SELECT COUNT(*) AS n FROM dishes");
console.log(`Catalogue ready. ${result.rows[0].n} dishes.`);
database().close();
