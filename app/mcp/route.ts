import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticate } from "@/lib/commerce";
import { createMcpServer } from "@/lib/tools";
import { AppError } from "@/lib/types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handle(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin) {
      const host = new URL(origin).host;
      if (host !== new URL(request.url).host && !["localhost","127.0.0.1"].includes(new URL(origin).hostname))
        return Response.json({ error:"Origin not allowed." }, { status:403 });
    }
    const match = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i);
    const user = await authenticate(match?.[1]);
    const server = createMcpServer(user);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator:undefined, enableJsonResponse:true });
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (e) {
    return Response.json({ error:e instanceof AppError ? e.message : "MCP request failed." },
      { status:e instanceof AppError ? e.status : 500, headers:{ "WWW-Authenticate":"Bearer" } });
  }
}
export const POST = handle;
export const GET = handle;
export const DELETE = handle;
