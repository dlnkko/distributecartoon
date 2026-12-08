-- The free trial is gone: generating needs a live membership again.

create or replace function public.authorize_member_generation(amount integer, project_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  owner uuid;
  payer uuid;
  existing uuid;
begin
  if authorize_member_generation.amount is null
     or authorize_member_generation.amount < 1
     or authorize_member_generation.amount > 20000
     or authorize_member_generation.project_id is null
     or length(authorize_member_generation.project_id) < 4 then
    raise exception 'Invalid credit amount';
  end if;

  select projects.owner_id into owner
  from public.projects as projects
  where projects.id = authorize_member_generation.project_id;

  if owner is null then
    raise exception 'Not allowed';
  elsif owner = actor or private.is_team_member(owner) then
    payer := case when owner = actor then actor else owner end;
  else
    raise exception 'Not allowed';
  end if;

  if not exists (
    select 1 from public.memberships
    where user_id = payer
      and status in ('active', 'trialing', 'past_due', 'canceling')
  ) then
    raise exception 'Membership required';
  end if;

  if not exists (
    select 1 from public.user_kie_keys
    where user_id = payer
      and length(trim(api_key)) >= 12
  ) then
    raise exception 'KIE API key required';
  end if;

  select charges.id into existing
  from public.generation_charges as charges
  where charges.project_id = authorize_member_generation.project_id
    and charges.user_id = payer
    and charges.consumed_at is null
    and charges.credits >= authorize_member_generation.amount
  order by charges.created_at desc
  limit 1;
  if existing is not null then
    return 0;
  end if;

  insert into public.generation_charges (user_id, project_id, credits)
  values (payer, authorize_member_generation.project_id, authorize_member_generation.amount);

  return 0;
end;
$$;
