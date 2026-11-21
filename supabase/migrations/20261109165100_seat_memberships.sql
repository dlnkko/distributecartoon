create table if not exists public.seat_memberships (
  membership_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.seat_memberships enable row level security;

revoke all on table public.seat_memberships from public, anon, authenticated;
