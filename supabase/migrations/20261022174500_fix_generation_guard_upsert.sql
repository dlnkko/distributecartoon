-- Saving a project is an upsert. Postgres runs the guard on the insert
-- before the update, so a charge that had just been paid was invisible
-- to the unqualified lookup and the film never started.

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
      and charges.user_id = auth.uid()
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
    and charges.user_id = auth.uid()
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
