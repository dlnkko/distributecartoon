-- AI apps that connect through the OAuth 2.1 server ask for a token scoped to
-- the MCP endpoint, so Supabase sets the token's audience to that URL. The
-- Data API only accepts "authenticated", which made every MCP query fail with
-- PGRST303. Tokens issued to OAuth clients get the usual audience back here;
-- ordinary app sign-ins are left as they are.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  claims jsonb := event -> 'claims';
begin
  if coalesce(event ->> 'client_id', claims ->> 'client_id', '') <> '' then
    claims := jsonb_set(claims, '{aud}', '"authenticated"');
  end if;
  return jsonb_set(event, '{claims}', claims);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;
