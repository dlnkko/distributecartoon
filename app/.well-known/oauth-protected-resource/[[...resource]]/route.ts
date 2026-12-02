import { protectedResourceMetadata } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

// Served at /.well-known/oauth-protected-resource and at
// /.well-known/oauth-protected-resource/api/mcp, the two paths MCP clients try.
export function GET(request: Request) {
  return Response.json(protectedResourceMetadata(request), {
    headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" },
  });
}
