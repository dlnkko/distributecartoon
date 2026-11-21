alter table public.saved_products
  add column if not exists is_app boolean not null default false;
