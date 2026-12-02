import { AsyncLocalStorage } from "node:async_hooks";
import { createServerClient } from "@supabase/ssr";
import { createClient as createTokenClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

type ServerClient = ReturnType<typeof cookieClient>;

// MCP requests sign in with an OAuth access token instead of the session
// cookie. The MCP route runs its tools inside this store, so every helper that
// calls createClient() acts as that user, with the same row-level security.
const bearer = new AsyncLocalStorage<string>();

export function withAccessToken<T>(token: string, work: () => T) {
  return bearer.run(token, work);
}

function clientForToken(token: string): ServerClient {
  const client = createTokenClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const getClaims = client.auth.getClaims.bind(client.auth);
  client.auth.getClaims = ((jwt?: string, ...rest: unknown[]) =>
    (getClaims as (...args: unknown[]) => ReturnType<typeof getClaims>)(jwt ?? token, ...rest)) as typeof client.auth.getClaims;
  return client as unknown as ServerClient;
}

export async function createClient() {
  const token = bearer.getStore();
  if (token) return clientForToken(token);
  return cookieClient(await cookies());
}

function cookieClient(cookieStore: Awaited<ReturnType<typeof cookies>>) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet, headers) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
            if (headers) {
              // Proxy refreshes cookies; Server Components can ignore this.
            }
          } catch {
            // Called from a Server Component without cookie write access.
          }
        },
      },
    },
  );
}
