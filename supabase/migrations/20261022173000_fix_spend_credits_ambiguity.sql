-- project_id is both a column and an argument, so the insert was ambiguous
-- and every charge failed before any credits were taken.

create or replace function public.spend_credits_for_generation(amount integer, project_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_balance integer;
  existing uuid;
begin
  if spend_credits_for_generation.amount is null
     or spend_credits_for_generation.amount < 1
     or spend_credits_for_generation.amount > 20000
     or spend_credits_for_generation.project_id is null
     or length(spend_credits_for_generation.project_id) < 4 then
    raise exception 'Invalid credit amount';
  end if;
  if not exists (
    select 1 from public.projects
    where id = spend_credits_for_generation.project_id
      and owner_id = auth.uid()
  ) then
    raise exception 'Not allowed';
  end if;

  select charges.id into existing
  from public.generation_charges as charges
  where charges.project_id = spend_credits_for_generation.project_id
    and charges.user_id = auth.uid()
    and charges.consumed_at is null
    and charges.credits >= spend_credits_for_generation.amount
  order by charges.created_at desc
  limit 1;
  if existing is not null then
    select credits into next_balance from public.profiles where id = auth.uid();
    return next_balance;
  end if;

  update public.profiles
  set credits = credits - spend_credits_for_generation.amount
  where id = auth.uid()
    and credits >= spend_credits_for_generation.amount
  returning credits into next_balance;

  if next_balance is null then
    raise exception 'Not enough credits';
  end if;

  insert into public.generation_charges (user_id, project_id, credits)
  values (auth.uid(), spend_credits_for_generation.project_id, spend_credits_for_generation.amount);

  return next_balance;
end;
$$;
