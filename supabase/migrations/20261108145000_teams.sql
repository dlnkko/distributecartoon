create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists team_members_owner_email
  on public.team_members (owner_id, email);

create table if not exists public.team_seats (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  extra_seats integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.seat_purchases (
  payment_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.team_members enable row level security;
alter table public.team_seats enable row level security;
alter table public.seat_purchases enable row level security;

revoke all on table public.team_members from public, anon, authenticated;
revoke all on table public.team_seats from public, anon, authenticated;
revoke all on table public.seat_purchases from public, anon, authenticated;

create or replace function private.is_team_member(owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.team_members as members
    join auth.users as users on users.id = (select auth.uid())
    where members.owner_id = owner
      and members.email = lower(users.email)
  );
$$;

revoke all on function private.is_team_member(uuid) from public, anon;
grant execute on function private.is_team_member(uuid) to authenticated;

drop policy if exists projects_select_team on public.projects;
create policy projects_select_team
  on public.projects
  for select
  to authenticated
  using (private.is_team_member(owner_id));

drop policy if exists projects_update_team on public.projects;
create policy projects_update_team
  on public.projects
  for update
  to authenticated
  using (private.is_team_member(owner_id))
  with check (private.is_team_member(owner_id));

create or replace function private.keep_project_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id and auth.uid() is distinct from old.owner_id then
    raise exception 'Not allowed';
  end if;
  return new;
end;
$$;

drop trigger if exists projects_keep_owner on public.projects;
create trigger projects_keep_owner
  before update on public.projects
  for each row execute function private.keep_project_owner();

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

create or replace function public.guard_project_generation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  was_on boolean;
  now_on boolean;
  needed integer;
  found uuid;
  paid integer;
begin
  if auth.uid() is null then
    return new;
  end if;

  now_on := coalesce(new.payload->>'keepGenerating', '') = 'true';
  was_on := tg_op = 'UPDATE' and coalesce(old.payload->>'keepGenerating', '') = 'true';
  if not now_on then
    return new;
  end if;

  needed := round(coalesce(
    nullif(new.payload->'song'->>'durationSeconds', '')::numeric,
    nullif(new.payload->>'targetDurationSeconds', '')::numeric,
    15
  ))::integer;
  if needed is null or needed < 1 then
    needed := 15;
  end if;
  if needed > 20000 then
    raise exception 'Invalid credit amount';
  end if;

  if was_on then
    select charges.credits into paid
    from public.generation_charges as charges
    where charges.project_id = new.id
      and (
        charges.user_id = auth.uid()
        or (charges.user_id = new.owner_id and private.is_team_member(new.owner_id))
      )
      and charges.consumed_at is not null
    order by charges.consumed_at desc
    limit 1;
    if paid is not null and needed > paid then
      raise exception 'Not enough credits';
    end if;
    return new;
  end if;

  if current_setting('clickframes.generation_paid', true) = new.id then
    return new;
  end if;

  select charges.id into found
  from public.generation_charges as charges
  where charges.project_id = new.id
    and (
      charges.user_id = auth.uid()
      or (charges.user_id = new.owner_id and private.is_team_member(new.owner_id))
    )
    and charges.consumed_at is null
    and charges.credits >= needed
  order by charges.created_at desc
  limit 1
  for update;

  if found is null then
    raise exception 'Not enough credits';
  end if;

  update public.generation_charges as charges
  set consumed_at = now()
  where charges.id = found;

  perform set_config('clickframes.generation_paid', new.id, true);
  return new;
end;
$$;
