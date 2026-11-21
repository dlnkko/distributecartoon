create table if not exists public.edit_balances (
  user_id uuid primary key references auth.users (id) on delete cascade,
  included_seconds integer not null default 0,
  purchased_seconds integer not null default 0,
  included_granted boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.edit_second_purchases (
  payment_id text primary key,
  membership_id text,
  user_id uuid not null,
  seconds integer not null,
  created_at timestamptz not null default now()
);

create unique index if not exists edit_second_purchases_membership_idx
  on public.edit_second_purchases (membership_id)
  where membership_id is not null;

create table if not exists public.edit_second_spends (
  job_id text primary key,
  user_id uuid not null,
  seconds integer not null,
  created_at timestamptz not null default now()
);

alter table public.edit_balances enable row level security;
alter table public.edit_second_purchases enable row level security;
alter table public.edit_second_spends enable row level security;

revoke all on table public.edit_balances from public, anon, authenticated;
revoke all on table public.edit_second_purchases from public, anon, authenticated;
revoke all on table public.edit_second_spends from public, anon, authenticated;
