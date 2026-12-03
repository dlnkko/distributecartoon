import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getAuthUser } from "@/lib/auth";
import { buildMcpServer } from "@/lib/mcp/server";
import { bearerToken, unauthorized } from "@/lib/mcp/oauth";
import { withAccessToken } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// plan_video waits up to four minutes; clone_video_ad and create_song_project
// run the clone and song routes in-process, which may take longer.
export const maxDuration = 800;

async function handle(request: Request) {
  const token = bearerToken(request);
  if (!token) return unauthorized(request, "invalid_request");
  return withAccessToken(token, async () => {
    const user = await getAuthUser();
    if (!user) return unauthorized(request);
    // Stateless: each request builds its own server, so it runs on any instance.
    const server = buildMcpServer(user);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(request);
    } finally {
      void server.close().catch(() => undefined);
    }
  });
}

export { handle as GET, handle as POST, handle as DELETE };
