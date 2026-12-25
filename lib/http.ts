import { ZodError } from "zod";
import { authenticate } from "./commerce";
import { AppError } from "./types";
export function getToken(request:Request) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const cookie = request.headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith("twiggy_session="))?.slice("twiggy_session=".length);
  return bearer || cookie;
}
export async function currentUser(request:Request) { return authenticate(getToken(request)); }
export function checkOrigin(request:Request) {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && new URL(origin).host !== new URL(request.url).host)) throw new AppError("Cross-origin request rejected.",403);
}
export async function body(request:Request) {
  const raw = await request.text();
  if (raw.length > 32768) throw new AppError("Request too large.",413);
  try { return JSON.parse(raw || "{}"); } catch { throw new AppError("Invalid JSON."); }
}
export function errorResponse(e:unknown) {
  const status = e instanceof AppError ? e.status : e instanceof ZodError ? 400 : 500;
  if (status === 500) console.error("Request failed", e);
  return Response.json({ error:e instanceof AppError ? e.message : e instanceof ZodError ? "Invalid request fields." : "Request failed." }, { status });
}
export function sessionResponse(data:unknown, token:string, request:Request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return Response.json(data, { headers:{ "Set-Cookie":`twiggy_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`, "Cache-Control":"no-store" } });
}
export function clearSession() {
  return Response.json({ ok:true }, { headers:{ "Set-Cookie":"twiggy_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" } });
}
