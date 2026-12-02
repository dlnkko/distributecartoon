// Clickframes uses Supabase Auth as its OAuth 2.1 authorization server. The MCP
// endpoint is the protected resource; AI apps discover where to sign in from
// the metadata below (RFC 9728) and then send the Supabase access token.

export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  const host = (request.headers.get("x-forwarded-host") || "").split(",")[0].trim();
  const proto = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  return host ? `${proto || url.protocol.replace(":", "")}://${host}` : url.origin;
}

export function mcpResourceUrl(request: Request) {
  return `${requestOrigin(request)}/api/mcp`;
}

export function resourceMetadataUrl(request: Request) {
  return `${requestOrigin(request)}/.well-known/oauth-protected-resource/api/mcp`;
}

export function authorizationServer() {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;
}

export function protectedResourceMetadata(request: Request) {
  return {
    resource: mcpResourceUrl(request),
    authorization_servers: [authorizationServer()],
    bearer_methods_supported: ["header"],
    // No "openid": Supabase only issues ID tokens with asymmetric signing keys.
    scopes_supported: ["email", "profile"],
    resource_name: "Clickframes",
  };
}

export function bearerToken(request: Request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "");
  return match?.[1]?.trim() || "";
}

export function unauthorized(request: Request, error = "invalid_token") {
  return new Response(JSON.stringify({ error: "Sign in to Clickframes to use this connector." }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer error="${error}", resource_metadata="${resourceMetadataUrl(request)}"`,
      "Access-Control-Expose-Headers": "WWW-Authenticate",
    },
  });
}
