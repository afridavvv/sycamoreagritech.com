-- Apply once to the separate website project. Operators work in Table Editor.
begin;
create schema if not exists inbox_private;
revoke all on schema inbox_private from public, anon, authenticated;
create table inbox_private.limits (
  bucket text primary key,
  starts timestamptz not null default now(),
  hits int not null default 1
);
alter table inbox_private.limits enable row level security;
revoke all on inbox_private.limits from public, anon, authenticated;

create table public.enquiries (
  reference text primary key default ('SAL-' || upper(left(replace(gen_random_uuid()::text,'-',''),12))),
  created_at timestamptz not null default now(),
  status text not null default 'new' check(status in ('new','contacted','quoted','won','closed','spam')),
  full_name text not null check (length(btrim(full_name)) between 1 and 90),
  company text,
  email text,
  phone text,
  category text not null check(category in ('wheat','sorghum','seed','hire','trade','other')),
  product text,
  machine text,
  quantity text,
  destination text,
  delivery_month text,
  specifications text,
  work_requested text,
  field_location text,
  preferred_date date,
  message text,
  language text not null check(language in ('en','zh','fr','pt')),
  source_page text not null,
  assigned_to text,
  staff_notes text,
  updated_at timestamptz not null default now(),
  request_id uuid not null unique,
  check (coalesce(email,phone) is not null)
);
create index enquiries_queue on public.enquiries(status,created_at desc);
alter table public.enquiries enable row level security;
revoke all on table public.enquiries from public, anon, authenticated, service_role;
create function inbox_private.touch() returns trigger language plpgsql set search_path='' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger update_timestamp before update on public.enquiries for each row execute function inbox_private.touch();

-- Only the server may call this function. A retry with the same UUID returns the original receipt.
create function public.receive_enquiry(p_id uuid, p_fields jsonb, p_bucket text)
returns text language plpgsql security definer set search_path='' as $$
declare
  receipt text;
  attempts int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select reference into receipt from public.enquiries where request_id=p_id;
  if found then return receipt; end if;
  delete from inbox_private.limits where starts < now() - interval '1 day';
  insert into inbox_private.limits as l (bucket) values (p_bucket)
  on conflict (bucket) do update
    set hits = case when l.starts < now()-interval '10 minutes' then 1 else least(1000,l.hits+1) end,
        starts = case when l.starts < now()-interval '10 minutes' then now() else l.starts end
  returning hits into attempts;
  if attempts > 12 then return 'limited'; end if;
  insert into public.enquiries (
    request_id, full_name, company, email, phone, category, product, machine, quantity,
    destination, delivery_month, specifications, work_requested, field_location, preferred_date,
    message, language, source_page
  ) values (
    p_id, p_fields->>'fullname', p_fields->>'company', p_fields->>'email', p_fields->>'phone',
    p_fields->>'product', p_fields->>'crop', p_fields->>'machine', p_fields->>'quantity',
    p_fields->>'port', p_fields->>'month', p_fields->>'spec', p_fields->>'job', p_fields->>'place',
    (p_fields->>'date')::date, p_fields->>'message', p_fields->>'lang', p_fields->>'page'
  ) returning reference into receipt;
  return receipt;
end;
$$;
revoke all on function public.receive_enquiry(uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.receive_enquiry(uuid,jsonb,text) to service_role;
comment on table public.enquiries is 'Website inbox. Only authorised project staff in Table Editor. Set status, assigned_to and staff_notes here.';
comment on column public.enquiries.status is 'new, contacted, quoted, won, closed or spam';
notify pgrst, 'reload schema';
commit;
