alter table public.edit_balances
  add column if not exists included_allowance integer not null default 0;
