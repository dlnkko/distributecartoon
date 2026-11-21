-- A signed-in user with no membership can generate up to 90 seconds, once.
-- Existing memberships keep the same check.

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
  used integer;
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
    select coalesce(sum(charges.credits), 0) into used
    from public.generation_charges as charges
    where charges.user_id = payer;
    if used + authorize_member_generation.amount > 90 then
      raise exception 'Free trial used up';
    end if;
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

create or replace function public.take_workflow_prep(
  member uuid,
  prep_kind text,
  hour_cap integer,
  month_cap integer
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  hour_count integer;
  month_count integer;
  heavy boolean;
begin
  if member is null or prep_kind not in ('plan', 'clone', 'story', 'brief') then
    return 'membership';
  end if;
  if hour_cap is null or month_cap is null or hour_cap < 1 or hour_cap > 100 or month_cap < 1 or month_cap > 2000 then
    return 'month';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(member::text, 0));

  delete from public.workflow_preps
  where user_id = member
    and created_at < pg_catalog.now() - interval '40 days';

  heavy := prep_kind in ('plan', 'clone', 'story');

  if heavy then
    select count(*) into hour_count
    from public.workflow_preps
    where user_id = member
      and kind in ('plan', 'clone', 'story')
      and created_at > pg_catalog.now() - interval '1 hour';
    select count(*) into month_count
    from public.workflow_preps
    where user_id = member
      and kind in ('plan', 'clone', 'story')
      and created_at > pg_catalog.now() - interval '30 days';
  else
    select count(*) into hour_count
    from public.workflow_preps
    where user_id = member
      and kind = 'brief'
      and created_at > pg_catalog.now() - interval '1 hour';
    select count(*) into month_count
    from public.workflow_preps
    where user_id = member
      and kind = 'brief'
      and created_at > pg_catalog.now() - interval '30 days';
  end if;

  if hour_count >= hour_cap then
    return 'hour';
  end if;
  if month_count >= month_cap then
    return 'month';
  end if;

  insert into public.workflow_preps (user_id, kind)
  values (member, prep_kind);
  return 'ok';
end;
$$;
